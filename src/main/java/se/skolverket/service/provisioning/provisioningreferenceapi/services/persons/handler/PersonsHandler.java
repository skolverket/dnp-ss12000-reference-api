package se.skolverket.service.provisioning.provisioningreferenceapi.services.persons.handler;

import io.vertx.core.Future;
import io.vertx.core.Handler;
import io.vertx.core.http.HttpServerResponse;
import io.vertx.core.json.JsonObject;
import io.vertx.ext.web.RoutingContext;
import lombok.extern.slf4j.Slf4j;
import se.skolverket.service.provisioning.provisioningreferenceapi.common.StreamingService;
import se.skolverket.service.provisioning.provisioningreferenceapi.common.handler.LookupHandler;
import se.skolverket.service.provisioning.provisioningreferenceapi.common.model.SimpleResponseBody;
import se.skolverket.service.provisioning.provisioningreferenceapi.services.persons.PersonsService;
import se.skolverket.service.provisioning.provisioningreferenceapi.services.persons.database.PersonsDatabaseService;
import se.skolverket.service.provisioning.provisioningreferenceapi.services.persons.model.Person;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import static se.skolverket.service.provisioning.provisioningreferenceapi.common.helper.Constants.LOOKUP_CIVIC_NOS;
import static se.skolverket.service.provisioning.provisioningreferenceapi.common.helper.Constants.LOOKUP_IDS;
import static se.skolverket.service.provisioning.provisioningreferenceapi.common.helper.Constants.PT_REQUEST;
import static se.skolverket.service.provisioning.provisioningreferenceapi.common.helper.Constants.QP_RELATIONSHIP_ENTITY_TYPE;
import static se.skolverket.service.provisioning.provisioningreferenceapi.common.helper.Constants.QP_RELATIONSHIP_ORGANISATION;
import static se.skolverket.service.provisioning.provisioningreferenceapi.common.helper.Constants.RELATIONSHIP_ENTITY_TYPE_ENROLMENT;
import static se.skolverket.service.provisioning.provisioningreferenceapi.common.helper.HandlerHelper.getBodyAndParse;
import static se.skolverket.service.provisioning.provisioningreferenceapi.common.helper.RequestHelper.*;

@Slf4j
public class PersonsHandler {

  private static final String KEY = "persons";

  public static Handler<RoutingContext> postPersons(PersonsService personsService) {
    return routingContext -> {
      List<Person> persons = getBodyAndParse(routingContext, Person.class, KEY);
      personsService.createPersons(persons)
        .onFailure(routingContext::fail)
        .onSuccess(strings -> response201Json(routingContext, new SimpleResponseBody(strings)));
    };
  }

  public static Handler<RoutingContext> getPersons(StreamingService streamingService) {
    return routingContext -> {
      HttpServerResponse response = routingContext.response();
      response.setChunked(true);
      try {
        JsonObject queryOptions = parseQueryOptions(routingContext.request().params());
        requireSupportedRelationshipFilter(queryOptions);
        streamingService.getStream(response, queryOptions)
          .onFailure(routingContext::fail)
          .onSuccess(_ -> response.end());
      } catch (Exception e) {
        response400Error(routingContext);
      }
    };
  }

  /**
   * The SS12000 {@code relationship.*} filter on {@code GET /persons}, reduced to the one
   * entity type this API can answer. The standard defines {@code relationship.organisation}
   * as "persons related to this organisation element" across SEVEN relation kinds, narrowed
   * by {@code relationship.entity.type}. Only {@code enrolment} is a single-collection match
   * here ({@code person.enrolments[].enroledAt}); duties would need a two-step query and
   * placements are not modelled at all. Answering such a request with enrolments only would
   * be wrong data rather than a missing feature, so:
   * <ul>
   *   <li>{@code relationship.organisation} REQUIRES {@code relationship.entity.type=enrolment};
   *   an absent type (which the standard reads as "all relation kinds") is a 400;</li>
   *   <li>any other {@code relationship.entity.type} value is a 400, with or without an
   *   organisation.</li>
   * </ul>
   * Runs on the parsed query options rather than the raw parameters, so a page token that
   * carries the filter forward is checked the same way as the first page.
   *
   * @throws IllegalArgumentException which {@link #getPersons} turns into a 400.
   */
  static void requireSupportedRelationshipFilter(JsonObject queryOptions) {
    JsonObject request = queryOptions.getJsonObject(PT_REQUEST);
    if (request == null) return;
    Object entityType = request.getValue(QP_RELATIONSHIP_ENTITY_TYPE);
    boolean hasOrganisation = request.containsKey(QP_RELATIONSHIP_ORGANISATION);
    if (entityType == null && !hasOrganisation) return;
    if (!RELATIONSHIP_ENTITY_TYPE_ENROLMENT.equals(entityType)) {
      throw new IllegalArgumentException("Unsupported '" + QP_RELATIONSHIP_ENTITY_TYPE + "': only '"
        + RELATIONSHIP_ENTITY_TYPE_ENROLMENT + "' is implemented, and '" + QP_RELATIONSHIP_ORGANISATION
        + "' requires it.");
    }
  }

  /**
   * Batch lookup of persons by {@code ids} and/or {@code civicNos} (personnummer) in a
   * single request. Results from both keys are merged and de-duplicated by person id.
   */
  public static Handler<RoutingContext> lookupPersons(PersonsDatabaseService personsDatabaseService) {
    return routingContext -> {
      final List<String> ids;
      final List<String> civicNos;
      try {
        ids = LookupHandler.extractIds(routingContext, LOOKUP_IDS);
        civicNos = LookupHandler.extractIds(routingContext, LOOKUP_CIVIC_NOS);
      } catch (Exception e) {
        log.warn("Unable to parse lookup body.", e);
        response400Error(routingContext);
        return;
      }

      Future<List<Person>> byIds = ids.isEmpty() ?
        Future.succeededFuture(List.of()) : personsDatabaseService.findPersonsByPersonIds(ids);
      Future<List<Person>> byCivicNos = civicNos.isEmpty() ?
        Future.succeededFuture(List.of()) : personsDatabaseService.findPersonsByCivicNos(civicNos);

      Future.all(byIds, byCivicNos)
        .onFailure(routingContext::fail)
        .onSuccess(cf -> {
          Map<String, Person> merged = new LinkedHashMap<>();
          cf.<List<Person>>resultAt(0).forEach(person -> merged.put(person.getId(), person));
          cf.<List<Person>>resultAt(1).forEach(person -> merged.putIfAbsent(person.getId(), person));
          response200Json(routingContext, LookupHandler.toData(new ArrayList<>(merged.values())));
        });
    };
  }

  public static Handler<RoutingContext> getPersonByPersonIds(PersonsService personsService) {
    return routingContext -> {
      String id = routingContext.request().getParam("id");
      personsService.getPersonsByPersonIds(List.of(id))
        .onFailure(routingContext::fail)
        .onSuccess(persons -> responseSingleResource(routingContext, persons));
    };
  }

  public static Handler<RoutingContext> putPersons(PersonsService personsService) {
    return routingContext -> {
      List<Person> persons = getBodyAndParse(routingContext, Person.class, KEY);
      personsService.updatePersons(persons)
        .onFailure(routingContext::fail)
        .onSuccess(strings -> {
          if (strings.isEmpty()) {
            response204(routingContext);
          } else {
            response201Json(routingContext, new SimpleResponseBody(strings));
          }
        });
    };
  }

  public static Handler<RoutingContext> deletePersons(PersonsService personsService) {
    return routingContext -> {
      List<Person> persons = getBodyAndParse(routingContext, Person.class, KEY);
      personsService.deletePersons(persons)
        .onFailure(throwable -> routingContext.fail(500, throwable))
        .onSuccess(_ -> response202Json(routingContext, new SimpleResponseBody("message", "Accepted")));
    };
  }
}
