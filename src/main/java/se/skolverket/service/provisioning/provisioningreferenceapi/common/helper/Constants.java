package se.skolverket.service.provisioning.provisioningreferenceapi.common.helper;

public final class Constants {

  private Constants() {
  }

  // Config
  public static final String CONFIG_KEY_MONGO_HOST = "REF_API_MONGO_HOST";
  public static final String CONFIG_KEY_MONGO_HOST_DEFAULT = "localhost";
  public static final String CONFIG_KEY_MONGO_PORT = "REF_API_MONGO_PORT";
  public static final Integer CONFIG_KEY_MONGO_PORT_DEFAULT = 27017;
  public static final String CONFIG_KEY_VALIDATION_BASE_URI = "VALIDATION_BASE_URI";
  public static final String CONFIG_KEY_VALIDATION_BASE_URI_DEFAULT = "https://no-configured-url.com";
  public static final String CONFIG_SS12000_AUTH_JWKS_URI = "SS12000_AUTH_JWKS_URI";
  public static final String CONFIG_SS12000_AUTH_IGNORE_JWT_WEBHOOKS = "SS12000_AUTH_IGNORE_JWT_WEBHOOKS";
  public static final String CONFIG_AUTH_JWT_CLAIM_LOCATION = "AUTH_JWT_CLAIM_LOCATION";
  public static final String CONFIG_AUTH_JWT_CLAIM_ORGANIZATION_ID = "AUTH_JWT_CLAIM_ORGANIZATION_ID";
  public static final String CONFIG_AUTH_JWT_CLAIM_LOCATION_DEFAULT = "http://localhost:8888";
  public static final String CONFIG_ORGANISATION_NO = "ORGANISATION_NO";

  public static final String CONFIG_HTTP_TRUST_ALL = "HTTP_TRUST_ALL";
  public static final String CONFIG_HTTP_PROXY_HOST = "HTTP_PROXY_HOST";
  public static final String CONFIG_HTTP_PROXY_PORT = "HTTP_PROXY_PORT";
  public static final Integer CONFIG_HTTP_PROXY_PORT_DEFAULT = 3128;
  public static final String CONFIG_HTTP_PROXY_EXCEPTIONS = "HTTP_PROXY_EXCEPTIONS";
  public static final String CONFIG_SUBSCRIPTION_EXPIRATION_DAYS = "SUBSCRIPTION_EXPIRATION_DAYS";
  public static final Integer CONFIG_SUBSCRIPTION_EXPIRATION_DAYS_DEFAULT = 90;

  //Query Params
  public static final String QP_PAGE_TOKEN = "pageToken";
  public static final String QP_LIMIT = "limit";
  public static final String QP_AFTER = "after";
  public static final String QP_BEFORE = "before";
  public static final String QP_ENTITIES = "entities";
  public static final String QP_META_CREATED_BEFORE = "meta.created.before";
  public static final String QP_META_CREATED_AFTER = "meta.created.after";
  public static final String QP_META_MODIFIED_BEFORE = "meta.modified.before";
  public static final String QP_META_MODIFIED_AFTER = "meta.modified.after";
  // SS12000 /persons relationship filter (standard section "relationship.*"). Only the
  // `enrolment` entity type is implemented - see PersonsHandler.requireSupportedRelationshipFilter.
  public static final String QP_RELATIONSHIP_ORGANISATION = "relationship.organisation";
  public static final String QP_RELATIONSHIP_ENTITY_TYPE = "relationship.entity.type";
  public static final String RELATIONSHIP_ENTITY_TYPE_ENROLMENT = "enrolment";

  //Path parameters
  public static final String PP_SUBSCRIPTION_ID = "subscriptionId";

  public static final String PP_ID = "id";

  //PageToken keys
  public static final String PT_CURSOR = "cursor";
  public static final String PT_INDEX = "index";
  public static final String PT_REQUEST = "req";

  //Mongodb $ Prefix
  public static final String DB_OBJECT_ID = "$oid";
  public static final String DB_GREATER_THAN = "$gt";
  public static final String DB_LESS_THAN = "$lt";
  public static final String DB_LESS_THAN_OR_EQUALS = "$lte";
  public static final String DB_MATCHES_ANY = "$in";
  public static final String DB_AND = "$and";
  public static final String DB_OR = "$or";
  public static final String DB_DATE = "$date";
  public static final String DB_REGEX = "$regex";
  public static final String DB_OPTIONS = "$options";

  //Lookup (batch fetch) keys
  public static final String LOOKUP_PATH = "/lookup";
  public static final String LOOKUP_IDS = "ids";
  public static final String LOOKUP_CIVIC_NOS = "civicNos";
  public static final String DATA = "data";

  //Bson
  public static final String BSON_ID = "_id";

  //Properties
  public static final String ID = "id";
  public static final String META = "meta";
  public static final String CREATED = "created";
  public static final String MODIFIED = "modified";
  public static final String RESOURCE = "resource";
  public static final String RESOURCE_TYPE = "resourceType";
  public static final String RESOURCE_TYPES = "resourceTypes";
  public static final String DELETED_ENTITY_ID = "deletedEntityId";
  public static final String EXPIRES = "expires";
  public static final String NAME = "name";
  public static final String TARGET = "target";


  // JWT
  public static final String JWT_REQUESTED_ACCESS_TYPE_LOCATION = "ss12000-api";
  public static final String JWT_REQUESTED_ACCESS_TYPE_ORGANISATION = "ss12000-api-organisation";
}
