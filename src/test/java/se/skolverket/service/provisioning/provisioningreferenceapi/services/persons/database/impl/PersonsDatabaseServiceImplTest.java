package se.skolverket.service.provisioning.provisioningreferenceapi.services.persons.database.impl;

import io.vertx.core.json.JsonObject;
import org.junit.jupiter.api.Test;
import se.skolverket.service.provisioning.provisioningreferenceapi.common.helper.DatabaseServiceHelper;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static se.skolverket.service.provisioning.provisioningreferenceapi.common.helper.Constants.QP_RELATIONSHIP_ENTITY_TYPE;
import static se.skolverket.service.provisioning.provisioningreferenceapi.common.helper.Constants.QP_RELATIONSHIP_ORGANISATION;

/**
 * Pins the /persons filter map: which standard query parameter lands on which Mongo path.
 * Pure (no Mongo), like DatabaseServiceHelperTest.
 */
class PersonsDatabaseServiceImplTest {

  @Test
  void relationshipOrganisationFiltersOnEnrolmentSchoolUnit() {
    JsonObject query = new JsonObject();
    DatabaseServiceHelper.applyFilters(
      new JsonObject()
        .put(QP_RELATIONSHIP_ENTITY_TYPE, "enrolment")
        .put(QP_RELATIONSHIP_ORGANISATION, "org-1"),
      query,
      PersonsDatabaseServiceImpl.FILTERS);

    // An exact match on the embedded reference's id; Mongo applies it to any array element.
    assertEquals("org-1", query.getString("enrolments.enroledAt.id"));
    // The entity type is a GATE (PersonsHandler), never a query fragment of its own.
    assertEquals(1, query.size());
  }

  @Test
  void entityTypeAloneProducesNoQueryFragment() {
    JsonObject query = new JsonObject();
    DatabaseServiceHelper.applyFilters(
      new JsonObject().put(QP_RELATIONSHIP_ENTITY_TYPE, "enrolment"),
      query,
      PersonsDatabaseServiceImpl.FILTERS);

    assertTrue(query.isEmpty());
  }
}
