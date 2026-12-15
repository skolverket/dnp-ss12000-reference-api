package se.skolverket.service.provisioning.provisioningreferenceapi.services.persons.database.impl;

import io.vertx.core.Future;
import io.vertx.core.json.JsonObject;
import io.vertx.core.streams.ReadStream;
import io.vertx.ext.mongo.MongoClient;
import lombok.extern.slf4j.Slf4j;
import se.skolverket.service.provisioning.provisioningreferenceapi.common.helper.DatabaseServiceHelper;
import se.skolverket.service.provisioning.provisioningreferenceapi.common.helper.DatabaseServiceHelper.FieldFilter;
import se.skolverket.service.provisioning.provisioningreferenceapi.services.persons.database.PersonsDatabaseService;
import se.skolverket.service.provisioning.provisioningreferenceapi.services.persons.model.Person;

import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;

import static se.skolverket.service.provisioning.provisioningreferenceapi.common.helper.Constants.DB_MATCHES_ANY;
import static se.skolverket.service.provisioning.provisioningreferenceapi.common.helper.Constants.QP_RELATIONSHIP_ORGANISATION;
import static se.skolverket.service.provisioning.provisioningreferenceapi.common.helper.DatabaseServiceHelper.FilterMatch.EQUALS;
import static se.skolverket.service.provisioning.provisioningreferenceapi.common.helper.DatabaseServiceHelper.FilterMatch.REGEX_CONTAINS;


@Slf4j
public class PersonsDatabaseServiceImpl implements PersonsDatabaseService {

  private static final String COLLECTION_NAME = "persons";

  // Standard SS12000 /persons query parameters supported server-side. The three text
  // filters are case-insensitive substring matches so the UI search box can match partial
  // input; the lookup endpoint and the EPPN uniqueness check stay exact (see below).
  //
  // `relationship.organisation` is the standard's "persons related to this school unit"
  // filter. Of its seven `relationship.entity.type` values only `enrolment` is implemented
  // (an exact match on `person.enrolments[].enroledAt.id`); PersonsHandler rejects the
  // others with 400 BEFORE the query is built, so this mapping is never applied to a
  // request that meant duties, placements or group memberships.
  // Package-private so PersonsDatabaseServiceImplTest can pin the mapping.
  static final Map<String, FieldFilter> FILTERS = Map.of(
    "civicNo", new FieldFilter("civicNo.value", REGEX_CONTAINS),
    "eduPersonPrincipalName", new FieldFilter("eduPersonPrincipalNames", REGEX_CONTAINS),
    "nameContains", new FieldFilter(List.of("givenName", "middleName", "familyName"), REGEX_CONTAINS),
    QP_RELATIONSHIP_ORGANISATION, new FieldFilter("enrolments.enroledAt.id", EQUALS)
  );

  private final MongoClient mongoClient;

  public PersonsDatabaseServiceImpl(MongoClient mongoClient) {
    this.mongoClient = mongoClient;
  }

  @Override
  public Future<List<Person>> findPersons(JsonObject queryOptions) {
    try {
      return DatabaseServiceHelper.findDataTypes(mongoClient, COLLECTION_NAME, queryOptions)
        .compose(jsonObjects -> Future.succeededFuture(jsonObjects.stream().map(Person::fromBson).collect(Collectors.toList())));
    } catch (Exception e) {
      log.error("Unexpected error.", e);
      return Future.failedFuture(e);
    }
  }

  @Override
  public Future<ReadStream<JsonObject>> findPersonsStream(JsonObject queryOptions) {
    try {
      return DatabaseServiceHelper.findDataTypesStream(mongoClient, COLLECTION_NAME, queryOptions, FILTERS);
    } catch (Exception e) {
      log.error("Unexpected error.", e);
      return Future.failedFuture(e);
    }
  }

  @Override
  public Future<List<Person>> findPersonsByPersonIds(List<String> personIds) {
    return DatabaseServiceHelper.findDataTypesByIds(mongoClient, COLLECTION_NAME, personIds)
      .compose(jsonObjects -> Future.succeededFuture(jsonObjects.stream().map(Person::fromBson).collect(Collectors.toList())));
  }

  @Override
  public Future<List<Person>> findPersonsByCivicNos(List<String> civicNos) {
    JsonObject query = new JsonObject().put("civicNo.value", new JsonObject().put(DB_MATCHES_ANY, civicNos));
    return mongoClient.find(COLLECTION_NAME, query)
      .compose(jsonObjects -> Future.succeededFuture(jsonObjects.stream().map(Person::fromBson).collect(Collectors.toList())));
  }


  @Override
  public Future<List<Person>> getPersonsByEPPN(List<String> eppnList) {
    JsonObject query = new JsonObject()
      .put("eduPersonPrincipalNames", new JsonObject()
        .put("$in", eppnList)
      );
    return mongoClient.find(COLLECTION_NAME, query)
      .compose(jsonObjects -> Future.succeededFuture(jsonObjects.stream().map(Person::fromBson).collect(Collectors.toList())));
  }

  @Override
  public Future<List<String>> savePersons(List<Person> persons) {
    return DatabaseServiceHelper.saveDataTypes(mongoClient, COLLECTION_NAME, persons);
  }

  @Override
  public Future<List<String>> insertPersons(List<Person> persons) {
    return DatabaseServiceHelper.insertDataTypes(mongoClient, COLLECTION_NAME, persons);
  }

  @Override
  public Future<List<String>> deletePersons(List<Person> persons) {
    return DatabaseServiceHelper.deleteDataTypes(mongoClient, COLLECTION_NAME, persons);
  }
}
