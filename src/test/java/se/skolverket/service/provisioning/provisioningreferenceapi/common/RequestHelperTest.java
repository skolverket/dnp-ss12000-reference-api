package se.skolverket.service.provisioning.provisioningreferenceapi.common;

import io.vertx.core.MultiMap;
import io.vertx.core.json.JsonArray;
import io.vertx.core.json.JsonObject;
import org.junit.jupiter.api.Test;
import se.skolverket.service.provisioning.provisioningreferenceapi.common.helper.RequestHelper;


import static org.junit.jupiter.api.Assertions.*;
import static se.skolverket.service.provisioning.provisioningreferenceapi.common.helper.Constants.*;

public class RequestHelperTest {

  /*
  {
    "req": {},
    "cursor": {
        "index": "uuid",
        "limit": 666
    }
  }
   */
  private static final String BASE_64_SAMPLE_PAGE_TOKEN = "ewogICAgInJlcSI6IHt9LAogICAgImN1cnNvciI6IHsKICAgICAgICAiaW5kZXgiOiAidXVpZCIsCiAgICAgICAgImxpbWl0IjogNjY2CiAgICB9Cn0=";

  @Test
  void queryParamsValidSuccess() {
    MultiMap queryParams = MultiMap.caseInsensitiveMultiMap();
    queryParams.set(QP_LIMIT, "10");
    queryParams.set(QP_META_CREATED_AFTER, "2015-12-12T10:30:00Z");

    assertTrue(RequestHelper.queryParamsValid(queryParams));
  }

  @Test
  void queryParamsValidInvalid() {
    MultiMap queryParams = MultiMap.caseInsensitiveMultiMap();
    queryParams.set(QP_PAGE_TOKEN, "base64stuff");
    queryParams.set(QP_META_CREATED_AFTER, "2015-12-12T10:30:00+01:00");

    assertFalse(RequestHelper.queryParamsValid(queryParams));
  }

  @Test
  void parseQueryOptionsPageToken() {
    MultiMap queryParams = MultiMap.caseInsensitiveMultiMap();
    queryParams.set(QP_PAGE_TOKEN, BASE_64_SAMPLE_PAGE_TOKEN);

    JsonObject queryOptions = RequestHelper.parseQueryOptions(queryParams);
    assertEquals(666, queryOptions.getJsonObject("cursor").getInteger("limit"));
    assertEquals("uuid", queryOptions.getJsonObject("cursor").getString("index"));
    assertTrue(queryOptions.getJsonObject("req").isEmpty());
  }

  @Test
  void parseQueryOptionsNoPageToken() {
    MultiMap queryParams = MultiMap.caseInsensitiveMultiMap();
    queryParams.set(QP_LIMIT, "666");
    queryParams.set(QP_META_MODIFIED_AFTER, "2005-01-01T12:13:13.000Z");

    JsonObject queryOptions = RequestHelper.parseQueryOptions(queryParams);
    assertEquals(666, queryOptions.getJsonObject("cursor").getInteger("limit"));
    assertEquals("2005-01-01T12:13:13.000Z", queryOptions.getJsonObject("req").getString("meta.modified.after"));
  }

  @Test
  void parseQueryOptionsPassesStandardFilterParamThrough() {
    MultiMap queryParams = MultiMap.caseInsensitiveMultiMap();
    queryParams.set("person", "person-1");

    JsonObject queryOptions = RequestHelper.parseQueryOptions(queryParams);
    // A single-valued, non-special parameter is passed through into the request object
    // so the per-service query builder can map it to a Mongo filter.
    assertEquals("person-1", queryOptions.getJsonObject("req").getString("person"));
  }

  @Test
  void parseQueryOptionsCollectsRepeatedFilterParamAsArray() {
    MultiMap queryParams = MultiMap.caseInsensitiveMultiMap();
    queryParams.add("groupType", "Klass");
    queryParams.add("groupType", "Mentor");

    JsonObject queryOptions = RequestHelper.parseQueryOptions(queryParams);
    // Repeated parameters are stored as an array so they can drive an `$in` filter.
    assertEquals(new JsonArray().add("Klass").add("Mentor"), queryOptions.getJsonObject("req").getJsonArray("groupType"));
  }
}
