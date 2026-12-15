package se.skolverket.service.provisioning.provisioningreferenceapi.dataingest;

import io.vertx.core.Vertx;
import io.vertx.ext.web.client.WebClient;
import io.vertx.junit5.Timeout;
import io.vertx.junit5.VertxExtension;
import io.vertx.junit5.VertxTestContext;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import se.skolverket.service.provisioning.provisioningreferenceapi.dataingest.helper.TestIngestServiceVerticle;

import static org.junit.jupiter.api.Assertions.*;

import java.util.concurrent.TimeUnit;


@ExtendWith(VertxExtension.class)
class DataIngestGatewayVerticleTest {

  @BeforeEach
  @DisplayName("Deploy a verticle")
  void deploy_verticle(Vertx vertx, VertxTestContext testContext) {
    vertx.deployVerticle(TestIngestServiceVerticle.class.getName())
      .compose(s -> vertx.deployVerticle(DataIngestGatewayVerticle.class.getName()))
      .onComplete(testContext.succeedingThenComplete());
  }

  @Test
  @DisplayName("HTTP GET /test-service")
  @Timeout(value = 10, timeUnit = TimeUnit.SECONDS)
  void get(Vertx vertx, VertxTestContext testContext) {
    WebClient client = WebClient.create(vertx);
    client.get(8889, "localhost", String.format("/%s", "test-service"))
      .send()
      .onComplete(
        testContext.succeeding(bufferHttpResponse ->
          testContext.verify(() -> {
            assertEquals(200, bufferHttpResponse.statusCode());
            assertEquals("Hello World", bufferHttpResponse.bodyAsJsonObject().getString("message"));
            assertEquals("application/json", bufferHttpResponse.getHeader("Content-Type"));
            testContext.completeNow();
          })
        )
      );
  }

  @Test
  @DisplayName("HTTP GET /test-service/sub-path")
  @Timeout(value = 10, timeUnit = TimeUnit.SECONDS)
  void getSubPath(Vertx vertx, VertxTestContext testContext) {
    WebClient client = WebClient.create(vertx);
    client.get(8889, "localhost", String.format("/%s/sub-path", "test-service"))
      .send()
      .onComplete(
        testContext.succeeding(bufferHttpResponse ->
          testContext.verify(() -> {
            assertEquals(200, bufferHttpResponse.statusCode());
            assertEquals("Hello World", bufferHttpResponse.bodyAsJsonObject().getString("message"));
            assertEquals("/sub-path", bufferHttpResponse.bodyAsJsonObject().getString("path"));
            testContext.completeNow();
          })
        )
      );
  }

  @Test
  @DisplayName("HTTP GET /ui/ serves the UI index page")
  @Timeout(value = 10, timeUnit = TimeUnit.SECONDS)
  void getUiIndex(Vertx vertx, VertxTestContext testContext) {
    WebClient client = WebClient.create(vertx);
    client.get(8889, "localhost", "/ui/")
      .send()
      .onComplete(
        testContext.succeeding(bufferHttpResponse ->
          testContext.verify(() -> {
            // Also pins that the /ui/ route path is stripped before the web root is resolved:
            // the index lives at webroot/ingest/index.html, not webroot/ingest/ui/index.html.
            assertEquals(200, bufferHttpResponse.statusCode());
            assertTrue(bufferHttpResponse.getHeader("Content-Type").startsWith("text/html"));
            assertTrue(bufferHttpResponse.bodyAsString().contains("<div id=\"app\"></div>"));
            // The index page names the hashed bundle files of this release, so a browser must ask
            // for it again on every visit instead of keeping it for a day.
            assertEquals("no-cache", bufferHttpResponse.getHeader("Cache-Control"));
            testContext.completeNow();
          })
        )
      );
  }

  @Test
  @DisplayName("HTTP GET /ui/groups/abc serves the UI index page (SPA deep link)")
  @Timeout(value = 10, timeUnit = TimeUnit.SECONDS)
  void getUiDeepLink(Vertx vertx, VertxTestContext testContext) {
    WebClient client = WebClient.create(vertx);
    client.get(8889, "localhost", "/ui/groups/abc")
      .send()
      .onComplete(
        testContext.succeeding(bufferHttpResponse ->
          testContext.verify(() -> {
            assertEquals(200, bufferHttpResponse.statusCode());
            assertTrue(bufferHttpResponse.getHeader("Content-Type").startsWith("text/html"));
            assertTrue(bufferHttpResponse.bodyAsString().contains("<div id=\"app\"></div>"));
            assertEquals("no-cache", bufferHttpResponse.getHeader("Cache-Control"));
            testContext.completeNow();
          })
        )
      );
  }

  @Test
  @DisplayName("HTTP GET /ui/groups/1.2 with Accept: text/html serves the UI index page")
  @Timeout(value = 10, timeUnit = TimeUnit.SECONDS)
  void getUiDeepLinkWithDottedSegment(Vertx vertx, VertxTestContext testContext) {
    WebClient client = WebClient.create(vertx);
    client.get(8889, "localhost", "/ui/groups/1.2")
      .putHeader("Accept", "text/html,application/xhtml+xml")
      .send()
      .onComplete(
        testContext.succeeding(bufferHttpResponse ->
          testContext.verify(() -> {
            assertEquals(200, bufferHttpResponse.statusCode());
            assertTrue(bufferHttpResponse.bodyAsString().contains("<div id=\"app\"></div>"));
            testContext.completeNow();
          })
        )
      );
  }

  @Test
  @DisplayName("HTTP GET /ui/assets/does-not-exist.js is a 404, not the index page")
  @Timeout(value = 10, timeUnit = TimeUnit.SECONDS)
  void getUiMissingAsset(Vertx vertx, VertxTestContext testContext) {
    WebClient client = WebClient.create(vertx);
    client.get(8889, "localhost", "/ui/assets/does-not-exist.js")
      .send()
      .onComplete(
        testContext.succeeding(bufferHttpResponse ->
          testContext.verify(() -> {
            // A missing asset must 404. Answering it with index.html and a 200 turns a typo into
            // an unrelated MIME type error in the browser console.
            assertEquals(404, bufferHttpResponse.statusCode());
            assertFalse(bufferHttpResponse.bodyAsString().contains("<div id=\"app\"></div>"));
            testContext.completeNow();
          })
        )
      );
  }

  @Test
  @DisplayName("HTTP GET /openapi/ still serves the OpenAPI UI")
  @Timeout(value = 10, timeUnit = TimeUnit.SECONDS)
  void getOpenApi(Vertx vertx, VertxTestContext testContext) {
    WebClient client = WebClient.create(vertx);
    client.get(8889, "localhost", "/openapi/")
      .send()
      .onComplete(
        testContext.succeeding(bufferHttpResponse ->
          testContext.verify(() -> {
            assertEquals(200, bufferHttpResponse.statusCode());
            assertTrue(bufferHttpResponse.getHeader("Content-Type").startsWith("text/html"));
            testContext.completeNow();
          })
        )
      );
  }


}
