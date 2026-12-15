package se.skolverket.service.provisioning.provisioningreferenceapi.common.helper;

import com.mongodb.MongoWriteException;
import com.mongodb.WriteError;
import io.vertx.core.Future;

import io.vertx.core.json.JsonArray;
import io.vertx.core.json.JsonObject;
import io.vertx.core.streams.ReadStream;
import io.vertx.ext.mongo.BulkOperation;
import io.vertx.ext.mongo.FindOptions;
import io.vertx.ext.mongo.MongoClient;
import io.vertx.serviceproxy.ServiceException;
import lombok.extern.slf4j.Slf4j;
import se.skolverket.service.provisioning.provisioningreferenceapi.common.model.DataType;

import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedList;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.regex.Pattern;
import java.util.stream.Collectors;

import static se.skolverket.service.provisioning.provisioningreferenceapi.common.helper.Constants.*;

@SuppressWarnings("rawtypes")
@Slf4j
public class DatabaseServiceHelper {

  private static final String META_MODIFIED = "meta.modified";
  private static final String META_CREATED = "meta.created";

  private DatabaseServiceHelper() {
  }

  public static JsonObject parseMongoConfig(JsonObject config) {
    return new JsonObject()
      .put("host", config.getString(CONFIG_KEY_MONGO_HOST, CONFIG_KEY_MONGO_HOST_DEFAULT))
      .put("port", config.getInteger(CONFIG_KEY_MONGO_PORT, CONFIG_KEY_MONGO_PORT_DEFAULT));
  }

  public static <T extends DataType> Future<List<String>> insertDataTypes(MongoClient mongoClient, final String collection, List<T> dataTypes) {
    List<String> ids = dataTypes.stream().map(DataType::getId).collect(Collectors.toList());
    try {
      return findDataTypesByIds(mongoClient, collection, ids)
        .compose(list -> {
          if (list.isEmpty()) {
            List<BulkOperation> bulkOperations = dataTypes.stream()
              .map(obj -> BulkOperation.createInsert(addNewMetaObject(obj.toBson())))
              .collect(Collectors.toList());
            return mongoClient.bulkWrite(collection, bulkOperations)
              .compose(mongoClientBulkWriteResult -> Future.succeededFuture(ids))
              .recover(DatabaseServiceHelper::errorHandler);
          } else {
            return Future.failedFuture(
              new ServiceException(
                409,
                "Key conflict.",
                new JsonObject()
                  .put("id", list.stream().map(entries -> entries.getString("_id")).collect(Collectors.toList()))
              )
            );
          }
        });
    } catch (Exception e) {
      log.error("Unexpected DB error.", e);
      return Future.failedFuture(e);
    }
  }

  /**
   * Saves a list of data model instances which extend DataType and updates
   * any existing meta-fields before saving.
   */
  public static <T extends DataType> Future<List<String>> saveDataTypes(MongoClient mongoClient, final String collection, List<T> dataTypes) {
    List<Future<String>> saveObjectFutureList = dataTypes.stream()
      .map(obj -> {
        log.info("Saving {} with id: {}.", obj.getClass().getSimpleName(), obj.getId());
        JsonObject bson = obj.toBson();
        try {
          return mongoClient.findOne(collection, new JsonObject().put(BSON_ID, obj.getId()), new JsonObject().put(META, 1))
            .compose(fetchedJsonObject -> {
              if (fetchedJsonObject != null) {
                updateMetaObject(bson, fetchedJsonObject);
              } else {
                addNewMetaObject(bson);
              }
              return mongoClient.save(collection, bson)
                .compose(s -> {
                  log.info("{} {} saved.", obj.getClass().getSimpleName(), obj.getId());
                  return Future.succeededFuture(Objects.requireNonNullElse(s, bson.getString(BSON_ID)));
                });
            });
        } catch (Exception e) {
          log.error("Unexpected DB error.", e);
          return Future.<String>failedFuture(e);
        }
      })
      .collect(Collectors.toList());

    return collectIds(saveObjectFutureList);
  }

  private static JsonObject addNewMetaObject(JsonObject jsonObject) {
    Instant now = Instant.now();
    return jsonObject.put(META, new JsonObject()
      .put(CREATED, new JsonObject().put(DB_DATE, now))
      .put(MODIFIED, new JsonObject().put(DB_DATE, now)));
  }

  private static JsonObject updateMetaObject(JsonObject bson, JsonObject fetchedJson) {
    String createdDate = Objects.requireNonNullElse(fetchedJson, addNewMetaObject(new JsonObject()))
      .getJsonObject(META).getString(CREATED);
    return bson.put(META, new JsonObject()
      .put(MODIFIED, new JsonObject().put(DB_DATE, Instant.now()))
      .put(CREATED, new JsonObject(createdDate)));
  }

  /**
   * Deletes from the input collection all objects that exist in the database.
   * This delete function will first query the DB for each input data instance
   * to verify the instance exists before issuing a document removal. This is
   * done in order to verify which instances are actually deleted, which is
   * important to keep track (in the deleted entities service) which objects
   * have been removed. Without this initial query, MongoDB only returns the
   * removal 'count', which isn't possible to correlate to instance IDs.
   */
  public static <T extends DataType> Future<List<String>> deleteDataTypes(MongoClient mongoClient, String collection, List<T> dataTypes) {
    log.info("Attempting to delete {} objects from {}.", dataTypes.size(), collection);
    /*
    1. Perform a query to find all documents that match any of the input IDs
    2. Delete the result documents
    3. Return a list of IDs that were actually deleted
     */
    final List<String> inputIds = dataTypes.stream().map(DataType::getId).collect(Collectors.toList());
    JsonObject findQuery = new JsonObject().put(BSON_ID, new JsonObject().put(DB_MATCHES_ANY, inputIds));
    try {
      return mongoClient.find(collection, findQuery)
        .compose(jsonObjects -> {
          log.info("Found {} objects to delete", jsonObjects.size());
          if (jsonObjects.isEmpty()) return Future.succeededFuture(new ArrayList<String>());

          final List<String> deleteIds = jsonObjects.stream().map(o -> o.getString(BSON_ID)).collect(Collectors.toList());
          JsonObject deleteQuery = new JsonObject().put(BSON_ID, new JsonObject().put(DB_MATCHES_ANY, deleteIds));
          return mongoClient.removeDocuments(collection, deleteQuery)
            .compose(_ -> Future.succeededFuture(deleteIds));
        })
        .recover(DatabaseServiceHelper::errorHandler);
    } catch (Exception e) {
      log.error("Unexpected DB error.", e);
      return Future.failedFuture(e);
    }
  }

  public static Future<List<String>> collectIds(List<Future<String>> saveObjectsFutureList) {
    return Future.all(saveObjectsFutureList)
      .compose(compositeFuture -> {
        List<String> createdIds = new LinkedList<>();
        for (int i = 0; i < compositeFuture.size(); i++) {
          if (compositeFuture.resultAt(i) != null) {
            log.info("ID: {}", compositeFuture.resultAt(i).toString());
            createdIds.add(compositeFuture.resultAt(i).toString());
          }
        }
        return Future.succeededFuture(createdIds);
      })
      .recover(DatabaseServiceHelper::errorHandler);
  }


  protected static JsonObject mongo11000ErrorToJson(String mongoErrorMessage) {
    String subString = "{ _id: \"";
    try {
      return new JsonObject().put("id", List.of(mongoErrorMessage.substring(mongoErrorMessage.lastIndexOf(subString) + subString.length(), mongoErrorMessage.lastIndexOf("\""))));
    } catch (Exception e) {
      return new JsonObject();
    }
  }

  public static Future errorHandler(Throwable throwable) {
    try {
      if (throwable instanceof MongoWriteException) {
        WriteError writeError = ((MongoWriteException) throwable).getError();
        switch (writeError.getCode()) {
          case 11000:
            return Future.failedFuture(new ServiceException(409, "Key conflict.", mongo11000ErrorToJson(writeError.getMessage())));
          default:
            log.error("Database error. Error message: {}", writeError.getMessage());
            return Future.failedFuture(new ServiceException(500, "Unknown database error."));
        }
      } else {
        log.error("Unknown database error.", throwable);
        return Future.failedFuture(new ServiceException(500, "Unknown database error."));
      }
    } catch (Exception e) {
      log.error("Unknown error occurred.", e);
      return Future.failedFuture(new ServiceException(500, "Unknown error occurred."));
    }

  }

  public static Future<List<JsonObject>> findDataTypesByIds(MongoClient mongoClient, final String collection, final List<String> ids) {
    JsonObject query = new JsonObject().put(BSON_ID, new JsonObject().put(DB_MATCHES_ANY, ids));
    try {
      return mongoClient.find(collection, query).recover(DatabaseServiceHelper::errorHandler);
    } catch (Exception e) {
      log.error("Unexpected DB error.", e);
      return Future.failedFuture(e);
    }
  }

  public static Future<List<JsonObject>> findDataTypes(MongoClient mongoClient, final String collection, final JsonObject queryOptions) {
    return findDataTypes(mongoClient, collection, queryOptions, Map.of());
  }

  /**
   * Find data types applying pagination, meta date-range filters and the supplied
   * {@code filterSpec} of standard SS12000 query parameters. The filter spec maps a
   * query-parameter name to the Mongo field path and match type to apply, allowing
   * server-side filtering (e.g. {@code /duties?person=}, {@code /activities?group=})
   * instead of fetching whole collections and filtering in the client.
   */
  public static Future<List<JsonObject>> findDataTypes(MongoClient mongoClient, final String collection,
                                                       final JsonObject queryOptions, final Map<String, FieldFilter> filterSpec) {
    try {
      JsonObject cursorOptions = queryOptions.getJsonObject(PT_CURSOR);
      JsonObject query = buildBaseQuery(queryOptions, filterSpec);

      //limit - default is (-1)
      int limit = cursorOptions.getInteger(QP_LIMIT);
      return mongoClient.findWithOptions(collection, query, new FindOptions()
          .setLimit(limit)
          //Sort is needed for correct pagination - descending order is (-1)
          .setSort(new JsonObject().put(BSON_ID, -1)))
        .recover(DatabaseServiceHelper::errorHandler);
    } catch (Exception e) {
      log.error("Unexpected DB error.", e);
      return Future.failedFuture(e);
    }
  }

  public static Future<ReadStream<JsonObject>> findDataTypesStream(MongoClient mongoClient, final String collection, final JsonObject queryOptions) {
    return findDataTypesStream(mongoClient, collection, queryOptions, Map.of());
  }

  public static Future<ReadStream<JsonObject>> findDataTypesStream(MongoClient mongoClient, final String collection,
                                                                   final JsonObject queryOptions, final Map<String, FieldFilter> filterSpec) {
    try {
      JsonObject cursorOptions = queryOptions.getJsonObject(PT_CURSOR);
      JsonObject query = buildBaseQuery(queryOptions, filterSpec);

      //limit - default is (-1)
      int limit = cursorOptions.getInteger(QP_LIMIT);
      return Future.succeededFuture(mongoClient.findBatchWithOptions(collection, query, new FindOptions()
          .setLimit(limit)
          //Sort is needed for correct pagination - descending order is (-1)
          .setSort(new JsonObject().put(BSON_ID, -1))
          .setBatchSize(500))
        .exceptionHandler(DatabaseServiceHelper::errorHandler));
    } catch (Exception e) {
      log.error("Unexpected DB error.", e);
      return Future.failedFuture(e);
    }
  }

  /**
   * Builds the Mongo query shared by the list and stream finders: pagination range
   * (on {@code _id}), meta date-range filters and the standard field filters.
   */
  private static JsonObject buildBaseQuery(JsonObject queryOptions, Map<String, FieldFilter> filterSpec) {
    JsonObject cursorOptions = queryOptions.getJsonObject(PT_CURSOR);

    //Pagination - range query
    JsonObject query = cursorOptions.containsKey(PT_INDEX) ?
      new JsonObject().put(BSON_ID, new JsonObject().put(DB_LESS_THAN, cursorOptions.getString(PT_INDEX))) : new JsonObject();

    JsonObject reqOptions = queryOptions.getJsonObject(PT_REQUEST);
    //Meta.created.*
    addMetaDateRangesToQuery(reqOptions, query, META_CREATED, QP_META_CREATED_BEFORE, QP_META_CREATED_AFTER);
    //Meta.modified.*
    addMetaDateRangesToQuery(reqOptions, query, META_MODIFIED, QP_META_MODIFIED_BEFORE, QP_META_MODIFIED_AFTER);
    //Standard SS12000 field filters (organisation, group, person, dutyRole, ...)
    applyFilters(reqOptions, query, filterSpec);

    return query;
  }

  /**
   * How a query parameter value is matched against a Mongo field.
   * <ul>
   *   <li>{@code EQUALS} - exact match. For an array field (e.g. {@code groups.id})
   *   Mongo matches documents where any element equals the value.</li>
   *   <li>{@code IN} - matches any of the supplied values ({@code $in}); accepts a
   *   repeated parameter, a comma-separated value, or a single value.</li>
   *   <li>{@code REGEX_CONTAINS} - case-insensitive substring match. With multiple
   *   field paths the match is an {@code $or} across them.</li>
   * </ul>
   */
  public enum FilterMatch {EQUALS, IN, REGEX_CONTAINS}

  /**
   * Maps a standard SS12000 query parameter to the Mongo field path(s) and the match
   * type used to build the filter.
   */
  public record FieldFilter(List<String> bsonPaths, FilterMatch match) {
    public FieldFilter(String bsonPath, FilterMatch match) {
      this(List.of(bsonPath), match);
    }
  }

  /**
   * Translates the recognised standard filters present in {@code reqOptions} into Mongo
   * query fragments. Parameters not present in {@code filterSpec} are ignored, so callers
   * cannot introduce non-standard query arguments through this path.
   */
  public static void applyFilters(JsonObject reqOptions, JsonObject query, Map<String, FieldFilter> filterSpec) {
    if (reqOptions == null || filterSpec == null) return;
    filterSpec.forEach((param, filter) -> {
      Object raw = reqOptions.getValue(param);
      if (raw == null) return;
      switch (filter.match()) {
        case EQUALS -> {
          String value = firstValue(raw);
          if (value != null) query.put(filter.bsonPaths().getFirst(), value);
        }
        case IN -> {
          JsonArray values = toValueArray(raw);
          if (!values.isEmpty()) query.put(filter.bsonPaths().getFirst(), new JsonObject().put(DB_MATCHES_ANY, values));
        }
        case REGEX_CONTAINS -> {
          String pattern = firstValue(raw);
          if (pattern == null || pattern.isEmpty()) return;
          if (filter.bsonPaths().size() == 1) {
            query.put(filter.bsonPaths().getFirst(), regexContains(pattern));
          } else {
            JsonArray or = new JsonArray();
            filter.bsonPaths().forEach(path -> or.add(new JsonObject().put(path, regexContains(pattern))));
            query.put(DB_OR, or);
          }
        }
      }
    });
  }

  private static String firstValue(Object raw) {
    if (raw instanceof JsonArray arr) {
      return arr.isEmpty() ? null : String.valueOf(arr.getValue(0));
    }
    return String.valueOf(raw);
  }

  private static JsonArray toValueArray(Object raw) {
    if (raw instanceof JsonArray arr) return arr;
    String value = String.valueOf(raw);
    JsonArray result = new JsonArray();
    // A single parameter may carry several comma-separated values.
    for (String part : value.split(",")) {
      String trimmed = part.trim();
      if (!trimmed.isEmpty()) result.add(trimmed);
    }
    return result;
  }

  // Literal (quoted) case-insensitive "contains" match - avoids regex injection from user input.
  private static JsonObject regexContains(String value) {
    return new JsonObject().put(DB_REGEX, Pattern.quote(value)).put(DB_OPTIONS, "i");
  }

  private static JsonObject addMetaDateRangesToQuery(JsonObject reqQueryOptions, JsonObject query, String metaType,
                                                     String metaBeforeKey, String metaAfterKey) {
    JsonObject metaObjectQuery = new JsonObject();

    if (reqQueryOptions.containsKey(metaBeforeKey)) {
      //date <=
      metaObjectQuery.put(DB_LESS_THAN_OR_EQUALS, new JsonObject().put(DB_DATE, reqQueryOptions.getString(metaBeforeKey)));
    }
    if (reqQueryOptions.containsKey(metaAfterKey)) {
      //date >
      metaObjectQuery.put(DB_GREATER_THAN, new JsonObject().put(DB_DATE, reqQueryOptions.getString(metaAfterKey)));
    }
    if (!metaObjectQuery.isEmpty()) {
      query.put(metaType, metaObjectQuery);
    }
    return metaObjectQuery;
  }
}
