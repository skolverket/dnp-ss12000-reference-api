package se.skolverket.service.provisioning.provisioningreferenceapi.common.handler;

import io.vertx.core.Future;
import io.vertx.core.Handler;
import io.vertx.core.json.JsonArray;
import io.vertx.core.json.JsonObject;
import io.vertx.ext.web.RoutingContext;
import lombok.extern.slf4j.Slf4j;
import se.skolverket.service.provisioning.provisioningreferenceapi.common.model.DataType;

import java.util.Collections;
import java.util.List;
import java.util.function.Function;
import java.util.stream.Collectors;

import static se.skolverket.service.provisioning.provisioningreferenceapi.common.helper.Constants.DATA;
import static se.skolverket.service.provisioning.provisioningreferenceapi.common.helper.RequestHelper.response200Json;
import static se.skolverket.service.provisioning.provisioningreferenceapi.common.helper.RequestHelper.response400Error;

/**
 * Generic handler for the SS12000 batch "lookup" endpoints ({@code POST /lookup}).
 * <p>
 * Lookup lets a client fetch many resources by id in a single request instead of a
 * loop of {@code GET /{id}} calls - e.g. resolving all members of a group with one
 * call after reading the group's memberships. The fetch is a single Mongo {@code $in}
 * query, so it is bounded and does not grow round-trips with the number of ids.
 * <p>
 * All work is asynchronous (the supplied fetch returns a {@link Future}) and the
 * handler holds no mutable state, so it is safe to share across the event loop.
 */
@Slf4j
public class LookupHandler {

  private LookupHandler() {
  }

  /**
   * Builds a lookup handler that reads {@code {"ids":[...]}} from the request body and
   * returns {@code {"data":[...]}} with the matching resources.
   *
   * @param byIds the batch-by-ids fetch for the resource (e.g. {@code db::findGroupsByGroupId})
   */
  public static <T extends DataType> Handler<RoutingContext> lookup(Function<List<String>, Future<List<T>>> byIds) {
    return routingContext -> {
      final List<String> ids;
      try {
        ids = extractIds(routingContext, "ids");
      } catch (Exception e) {
        log.warn("Unable to parse lookup body.", e);
        response400Error(routingContext);
        return;
      }
      byIds.apply(ids)
        .onFailure(routingContext::fail)
        .onSuccess(resources -> response200Json(routingContext, toData(resources)));
    };
  }

  /**
   * Reads a string array from the request body for the given key, returning an empty
   * list when the key is absent. Throws if the body is not a JSON object.
   */
  public static List<String> extractIds(RoutingContext routingContext, String key) {
    JsonObject body = routingContext.body() != null ? routingContext.body().asJsonObject() : null;
    if (body == null) return Collections.emptyList();
    JsonArray array = body.getJsonArray(key);
    if (array == null) return Collections.emptyList();
    return array.stream().map(String::valueOf).collect(Collectors.toList());
  }

  /**
   * Wraps a resource list in the standard {@code {"data":[...]}} response envelope.
   */
  public static <T extends DataType> JsonObject toData(List<T> resources) {
    JsonArray data = new JsonArray(resources.stream().map(DataType::toJson).collect(Collectors.toList()));
    return new JsonObject().put(DATA, data);
  }
}
