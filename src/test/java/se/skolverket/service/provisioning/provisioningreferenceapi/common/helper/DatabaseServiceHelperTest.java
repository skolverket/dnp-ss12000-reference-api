package se.skolverket.service.provisioning.provisioningreferenceapi.common.helper;

import io.vertx.core.json.JsonArray;
import io.vertx.core.json.JsonObject;
import org.junit.jupiter.api.Test;
import se.skolverket.service.provisioning.provisioningreferenceapi.common.helper.DatabaseServiceHelper.FieldFilter;

import java.util.List;
import java.util.Map;
import java.util.regex.Pattern;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static se.skolverket.service.provisioning.provisioningreferenceapi.common.helper.DatabaseServiceHelper.FilterMatch.EQUALS;
import static se.skolverket.service.provisioning.provisioningreferenceapi.common.helper.DatabaseServiceHelper.FilterMatch.IN;
import static se.skolverket.service.provisioning.provisioningreferenceapi.common.helper.DatabaseServiceHelper.FilterMatch.REGEX_CONTAINS;

/**
 * Unit tests for the standard SS12000 query-parameter -> Mongo filter translation.
 * These are pure (no Mongo/Vert.x runtime) and verify the query fragments only.
 */
class DatabaseServiceHelperTest {

  @Test
  void equalsFilterMapsToExactFieldMatch() {
    JsonObject query = new JsonObject();
    DatabaseServiceHelper.applyFilters(
      new JsonObject().put("person", "person-1"),
      query,
      Map.of("person", new FieldFilter("person.id", EQUALS)));

    assertEquals("person-1", query.getString("person.id"));
  }

  @Test
  void inFilterFromSingleValueWrapsInDollarIn() {
    JsonObject query = new JsonObject();
    DatabaseServiceHelper.applyFilters(
      new JsonObject().put("organisation", "org-1"),
      query,
      Map.of("organisation", new FieldFilter("organisation.id", IN)));

    assertEquals(new JsonArray().add("org-1"), query.getJsonObject("organisation.id").getJsonArray("$in"));
  }

  @Test
  void inFilterSplitsCommaSeparatedValue() {
    JsonObject query = new JsonObject();
    DatabaseServiceHelper.applyFilters(
      new JsonObject().put("schoolTypes", "GR, GY"),
      query,
      Map.of("schoolTypes", new FieldFilter("schoolType", IN)));

    assertEquals(new JsonArray().add("GR").add("GY"), query.getJsonObject("schoolType").getJsonArray("$in"));
  }

  @Test
  void inFilterAcceptsRepeatedValuesArray() {
    JsonObject query = new JsonObject();
    DatabaseServiceHelper.applyFilters(
      new JsonObject().put("groupType", new JsonArray().add("Klass").add("Mentor")),
      query,
      Map.of("groupType", new FieldFilter("groupType", IN)));

    assertEquals(new JsonArray().add("Klass").add("Mentor"), query.getJsonObject("groupType").getJsonArray("$in"));
  }

  @Test
  void regexContainsBuildsCaseInsensitiveLiteralMatch() {
    JsonObject query = new JsonObject();
    DatabaseServiceHelper.applyFilters(
      new JsonObject().put("nameContains", "and"),
      query,
      Map.of("nameContains", new FieldFilter("givenName", REGEX_CONTAINS)));

    JsonObject expected = new JsonObject().put("$regex", Pattern.quote("and")).put("$options", "i");
    assertEquals(expected, query.getJsonObject("givenName"));
  }

  @Test
  void regexContainsWithMultiplePathsBuildsOr() {
    JsonObject query = new JsonObject();
    DatabaseServiceHelper.applyFilters(
      new JsonObject().put("nameContains", "berg"),
      query,
      Map.of("nameContains", new FieldFilter(List.of("givenName", "familyName"), REGEX_CONTAINS)));

    JsonArray or = query.getJsonArray("$or");
    assertEquals(2, or.size());
    assertTrue(or.getJsonObject(0).containsKey("givenName"));
    assertTrue(or.getJsonObject(1).containsKey("familyName"));
  }

  @Test
  void parameterNotPresentLeavesQueryUntouched() {
    JsonObject query = new JsonObject();
    DatabaseServiceHelper.applyFilters(
      new JsonObject(),
      query,
      Map.of("person", new FieldFilter("person.id", EQUALS)));

    assertTrue(query.isEmpty());
  }

  @Test
  void unmappedParameterIsIgnored() {
    JsonObject query = new JsonObject();
    // A parameter present in the request but absent from the filter spec must not
    // produce a query fragment - callers cannot introduce non-standard arguments.
    DatabaseServiceHelper.applyFilters(
      new JsonObject().put("group", "g-1"),
      query,
      Map.of("person", new FieldFilter("person.id", EQUALS)));

    assertFalse(query.containsKey("groups.id"));
    assertTrue(query.isEmpty());
  }
}
