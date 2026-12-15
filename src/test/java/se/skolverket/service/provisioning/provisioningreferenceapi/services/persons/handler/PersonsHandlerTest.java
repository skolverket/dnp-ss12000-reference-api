package se.skolverket.service.provisioning.provisioningreferenceapi.services.persons.handler;

import io.vertx.core.Future;
import io.vertx.core.Vertx;
import io.vertx.core.http.HttpMethod;
import io.vertx.core.json.JsonArray;
import io.vertx.core.json.JsonObject;
import io.vertx.ext.web.client.WebClient;
import io.vertx.junit5.Timeout;
import io.vertx.junit5.VertxTestContext;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.mockito.Mockito;
import se.skolverket.service.provisioning.provisioningreferenceapi.common.StreamingService;
import se.skolverket.service.provisioning.provisioningreferenceapi.helper.AbstractRestApiHelper;
import se.skolverket.service.provisioning.provisioningreferenceapi.services.persons.PersonsService;

import java.util.List;
import java.util.UUID;
import java.util.concurrent.TimeUnit;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.ArgumentMatchers.any;
import static se.skolverket.service.provisioning.provisioningreferenceapi.services.persons.helper.PersonHelper.validPerson;

class PersonsHandlerTest extends AbstractRestApiHelper {

  private static final String BASE_URI = "/persons";
  private PersonsService personsService;

  @BeforeEach
  @DisplayName("PersonsHandlerTest setup.")
  void setup(VertxTestContext testContext) {
    personsService = Mockito.mock(PersonsService.class);
    testContext.completeNow();
  }

  @Test
  @DisplayName("Get persons to handler.")
  @Timeout(value = 10, timeUnit = TimeUnit.SECONDS)
  void getPersons(Vertx vertx, VertxTestContext testContext) {
    StreamingService streamingService = Mockito.mock(StreamingService.class);
    Mockito.when(streamingService.getStream(any(), any())).thenReturn(Future.succeededFuture());

    mockServer(vertx, HttpMethod.GET, BASE_URI, PersonsHandler.getPersons(streamingService), testContext)
      .onComplete(testContext.succeeding(port -> {
        WebClient client = WebClient.create(vertx);
        client.get(port, "localhost", BASE_URI)
          .send()
          .onComplete(
            testContext.succeeding(bufferHttpResponse ->
              testContext.verify(() -> {
                assertEquals(200, bufferHttpResponse.statusCode());
                testContext.completeNow();
              })
            )
          );
      }));
  }

  @Test
  @DisplayName("Get one person handler.")
  @Timeout(value = 10, timeUnit = TimeUnit.SECONDS)
  void getPerson(Vertx vertx, VertxTestContext testContext) {
    Mockito.when(personsService.getPersonsByPersonIds(any())).thenReturn(Future.succeededFuture(List.of(validPerson())));
    mockServer(vertx, HttpMethod.GET, BASE_URI + "/:id", PersonsHandler.getPersonByPersonIds(personsService), testContext)
      .onComplete(testContext.succeeding(port -> {
        WebClient client = WebClient.create(vertx);
        client.get(port, "localhost", BASE_URI + "/1234567890")
          .send()
          .onComplete(
            testContext.succeeding(bufferHttpResponse ->
              testContext.verify(() -> {
                assertEquals(200, bufferHttpResponse.statusCode());
                testContext.completeNow();
              })
            )
          );
      }));
  }
  @Test
  @DisplayName("Post persons to handler.")
  @Timeout(value = 10, timeUnit = TimeUnit.SECONDS)
  void postPersons(Vertx vertx, VertxTestContext testContext) {
    Mockito.when(personsService.createPersons(any())).thenReturn(Future.succeededFuture(List.of(UUID.randomUUID().toString())));
    mockServer(vertx, HttpMethod.POST, BASE_URI, PersonsHandler.postPersons(personsService), testContext)
      .onComplete(testContext.succeeding(port -> {
        WebClient client = WebClient.create(vertx);
        client.post(port, "localhost", BASE_URI)
          .sendJsonObject(new JsonObject().put("persons", new JsonArray().add(validPerson().toJson())))
          .onComplete(
            testContext.succeeding(bufferHttpResponse ->
              testContext.verify(() -> {
                assertEquals(201, bufferHttpResponse.statusCode());
                testContext.completeNow();
              })
            )
          );
      }));
  }

  @Test
  @DisplayName("Put persons to handler.")
  @Timeout(value = 10, timeUnit = TimeUnit.SECONDS)
  void putPersons(Vertx vertx, VertxTestContext testContext) {
    Mockito.when(personsService.createPersons(any())).thenReturn(Future.succeededFuture(List.of(UUID.randomUUID().toString())));
    mockServer(vertx, HttpMethod.PUT, BASE_URI, PersonsHandler.postPersons(personsService), testContext)
      .onComplete(testContext.succeeding(port -> {
        WebClient client = WebClient.create(vertx);
        client.put(port, "localhost", BASE_URI)
          .sendJsonObject(new JsonObject().put("persons", new JsonArray().add(validPerson().toJson())))
          .onComplete(
            testContext.succeeding(bufferHttpResponse ->
              testContext.verify(() -> {
                assertEquals(201, bufferHttpResponse.statusCode());
                testContext.completeNow();
              })
            )
          );
      }));
  }

  @Test
  @DisplayName("Delete persons to handler.")
  @Timeout(value = 10, timeUnit = TimeUnit.SECONDS)
  void deletePersonsSuccessTest(Vertx vertx, VertxTestContext testContext) {
    Mockito.when(personsService.deletePersons(any())).thenReturn(Future.succeededFuture());

    mockServer(vertx, HttpMethod.POST, BASE_URI, PersonsHandler.deletePersons(personsService), testContext)
      .onComplete(testContext.succeeding(ar -> {
        WebClient client = WebClient.create(vertx);
        client.post(ar, "localhost", BASE_URI)
          .sendJsonObject(new JsonObject().put("persons", new JsonArray().add(validPerson())))
          .onComplete(
            testContext.succeeding(response -> testContext.verify(() -> {
              assertEquals(202, response.statusCode());
              testContext.completeNow();
            })));
      }));
  }
  // --- The SS12000 relationship.* filter (enrolment only), gated in the handler. ---

  private void getPersonsExpecting(Vertx vertx, VertxTestContext testContext, String query, int expectedStatus) {
    StreamingService streamingService = Mockito.mock(StreamingService.class);
    Mockito.when(streamingService.getStream(any(), any())).thenReturn(Future.succeededFuture());

    mockServer(vertx, HttpMethod.GET, BASE_URI, PersonsHandler.getPersons(streamingService), testContext)
      .onComplete(testContext.succeeding(port -> {
        WebClient client = WebClient.create(vertx);
        client.get(port, "localhost", BASE_URI + query)
          .send()
          .onComplete(testContext.succeeding(response -> testContext.verify(() -> {
            assertEquals(expectedStatus, response.statusCode());
            testContext.completeNow();
          })));
      }));
  }

  @Test
  @DisplayName("GET /persons?relationship.entity.type=enrolment&relationship.organisation= is the supported filter.")
  @Timeout(value = 10, timeUnit = TimeUnit.SECONDS)
  void getPersonsByEnrolmentOrganisation(Vertx vertx, VertxTestContext testContext) {
    getPersonsExpecting(vertx, testContext,
      "?relationship.entity.type=enrolment&relationship.organisation=" + UUID.randomUUID(), 200);
  }

  @Test
  @DisplayName("GET /persons?relationship.organisation= without the entity type is rejected (would mean all relation kinds).")
  @Timeout(value = 10, timeUnit = TimeUnit.SECONDS)
  void getPersonsByOrganisationWithoutEntityTypeIsBadRequest(Vertx vertx, VertxTestContext testContext) {
    getPersonsExpecting(vertx, testContext, "?relationship.organisation=" + UUID.randomUUID(), 400);
  }

  @Test
  @DisplayName("GET /persons with an unimplemented relationship.entity.type is rejected.")
  @Timeout(value = 10, timeUnit = TimeUnit.SECONDS)
  void getPersonsByUnsupportedEntityTypeIsBadRequest(Vertx vertx, VertxTestContext testContext) {
    getPersonsExpecting(vertx, testContext,
      "?relationship.entity.type=duty&relationship.organisation=" + UUID.randomUUID(), 400);
  }

  @Test
  @DisplayName("requireSupportedRelationshipFilter: no relationship params is a no-op.")
  void relationshipFilterAbsentIsAccepted() {
    PersonsHandler.requireSupportedRelationshipFilter(
      new JsonObject().put("req", new JsonObject().put("nameContains", "and")));
  }
}
