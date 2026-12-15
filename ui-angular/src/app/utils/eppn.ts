// eduPersonPrincipalName format (REQ-VAL-01): one rule shared by the create, edit and
// import forms. local@domain.tld — letters, digits and . _ & = - only; the local part
// starts with a letter or digit, and the top-level label ends with one.
export const EPPN_RE =
  /^[a-zA-Z0-9][A-Za-z0-9._&=\-]+@[A-Za-z0-9._&=\-]+\.[A-Za-z0-9._&=\-][a-zA-Z0-9]+$/

// Maximum EPPN length (REQ-VAL-01). A HARD limit: the create, edit and import forms
// block on a longer value.
export const EPPN_MAX_LENGTH = 64
