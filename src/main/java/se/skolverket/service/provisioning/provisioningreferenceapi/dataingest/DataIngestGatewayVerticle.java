package se.skolverket.service.provisioning.provisioningreferenceapi.dataingest;

import io.vertx.core.AbstractVerticle;
import io.vertx.core.Future;
import io.vertx.core.Promise;
import io.vertx.core.http.HttpServerOptions;
import io.vertx.core.http.HttpServerResponse;
import io.vertx.core.json.JsonObject;
import io.vertx.ext.web.Router;
import io.vertx.ext.web.RoutingContext;
import io.vertx.ext.web.client.HttpRequest;
import io.vertx.ext.web.client.HttpResponse;
import io.vertx.ext.web.client.WebClient;
import io.vertx.ext.web.client.predicate.ResponsePredicateResult;
import io.vertx.ext.web.codec.BodyCodec;
import io.vertx.ext.web.handler.BodyHandler;
import io.vertx.ext.web.handler.LoggerHandler;
import io.vertx.ext.web.handler.StaticHandler;
import io.vertx.servicediscovery.ServiceDiscovery;
import io.vertx.servicediscovery.ServiceReference;
import lombok.extern.slf4j.Slf4j;

/**
 * Delegates requests to services registered to the cluster with the meta-tag 'ingest' set to true.
 */
@Slf4j
public class DataIngestGatewayVerticle extends AbstractVerticle {

  private static final String UI_PATH_PREFIX = "/ui/";
  private static final String UI_INDEX_PATH = UI_PATH_PREFIX + "index.html";

  private ServiceDiscovery serviceDiscovery;

  @Override
  public void start(Promise<Void> startPromise) {
    log.info("Starting DataIngestGatewayVerticle.");

    serviceDiscovery = ServiceDiscovery.create(vertx);

    Router router = Router.router(vertx);

    router.route().handler(LoggerHandler.create());
    router.route().handler(BodyHandler.create().setHandleFileUploads(false));
    router.get("/openapi/*").handler(StaticHandler.create("openapi/ingest").setIndexPage("index.html"));
    // The School Administration UI is mounted under /ui/ and not at the root: its client-side
    // routes (/persons, /groups, /organisations, ...) are the same paths the dispatch regex below
    // resolves as service names, so an SPA at / would shadow the very API it calls. Routes match in
    // registration order, so this must stay above the dispatch regex.
    router.get(UI_PATH_PREFIX + "*").handler(this::revalidateUiIndex);
    router.get(UI_PATH_PREFIX + "*").handler(StaticHandler.create("webroot/ingest").setIndexPage("index.html"));
    router.get(UI_PATH_PREFIX + "*").handler(this::serveUiIndex);
    router.routeWithRegex("\\/(?<service>[^\\/]+)(\\/*.*)").handler(this::dispatchRequest);

    vertx.createHttpServer(new HttpServerOptions().setCompressionSupported(true)).requestHandler(router).listen(8889, http -> {
      if (http.succeeded()) {
        log.info("DataIngestGatewayVerticle started on port {}", http.result().actualPort());
        startPromise.complete();
      } else {
        startPromise.fail(http.cause());
      }
    });
  }

  /**
   * StaticHandler lets browsers keep every file for a day. That suits the bundle files, whose names
   * carry a content hash, but not index.html: it names those files, so a kept copy asks for the
   * bundle of the previous release, which a deploy has removed. StaticHandler only adds its
   * Cache-Control when none is set, so this must run before it. A deep link passes here again after
   * serveUiIndex reroutes it to index.html.
   */
  private void revalidateUiIndex(RoutingContext routingContext) {
    String path = routingContext.normalizedPath();
    if (UI_PATH_PREFIX.equals(path) || UI_INDEX_PATH.equals(path)) {
      routingContext.response().putHeader("Cache-Control", "no-cache");
    }
    routingContext.next();
  }

  /**
   * History-mode fallback for the UI: a deep link such as /ui/groups/{id} has no file on disk, and
   * StaticHandler calls next() when it finds none, so serve index.html and let the router in the
   * browser resolve the path.
   * <p>
   * Only navigation requests are rerouted. Rerouting everything would answer a mistyped bundle URL
   * with index.html and a 200, leaving the browser to report a confusing MIME type error instead of
   * the 404 that actually happened.
   */
  private void serveUiIndex(RoutingContext routingContext) {
    String path = routingContext.request().path();
    String lastSegment = path.substring(path.lastIndexOf('/') + 1);
    String accept = routingContext.request().getHeader("Accept");
    boolean navigation = !lastSegment.contains(".") || (accept != null && accept.contains("text/html"));
    // UI_INDEX_PATH reaching here means index.html itself is missing (a jar built with -Dskip.ui);
    // rerouting to it again would loop.
    if (navigation && !UI_INDEX_PATH.equals(path)) {
      routingContext.reroute(UI_INDEX_PATH);
    } else {
      routingContext.fail(404);
    }
  }

  private void dispatchRequest(RoutingContext routingContext) {
    String serviceName = routingContext.pathParam("service");
    String servicePath = routingContext.request().uri().substring(serviceName.length() + 1); // Length of "/[service name]"
    log.info("New service request to '{}', dispatching request to URI '{}'.", serviceName, servicePath);
    serviceDiscovery.getRecord(new JsonObject().put("name", serviceName).put("ingest", true),
      ar -> {
        if (ar.succeeded() && ar.result() != null) {
          // Retrieve the service reference
          ServiceReference reference = serviceDiscovery.getReference(ar.result());
          // Retrieve the service object
          WebClient webClient = reference.getAs(WebClient.class);

          // Prepend '/' in case of query parameters to avoid a router exception
          final String finalSvcPath = servicePath.length() > 0 && servicePath.charAt(0) == '?' ? "/" + servicePath : servicePath;

          // Prepare request to underlying service and pipe response from service to client reply.
          HttpServerResponse clientResponse = routingContext.response()
            .putHeader("Content-Type", "application/json")
            .setChunked(true);

          HttpRequest<Void> request = webClient.request(routingContext.request().method(), finalSvcPath)
            .as(BodyCodec.pipe(clientResponse, false))
            .putHeaders(routingContext.request().headers())
            .expect(voidHttpResponse -> {
              clientResponse.setStatusCode(voidHttpResponse.statusCode());
              return ResponsePredicateResult.success();
            });

          Future<HttpResponse<Void>> serviceReply;
          if (routingContext.body() != null) {
            serviceReply = request.sendBuffer(routingContext.body().buffer());
          } else {
            serviceReply = request.send();
          }
          serviceReply.onSuccess(serviceResponse -> {
            clientResponse.end();
          }).onFailure(e -> {
            log.error("Error dispatching request to service. ", e);
            routingContext.fail(500, e);
          }).eventually(v -> {
            try {
              webClient.close();
              reference.release();
            } catch (Exception e) {
              // NOP, This is ok.
            }
            return Future.succeededFuture(v);
          });
        } else {
          log.error("Error getting service with name {}.", serviceName, ar.cause());
          routingContext.fail(404);
        }
      });
  }

}
