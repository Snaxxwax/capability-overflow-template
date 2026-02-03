// Capability Overflow Type Definitions
// Source: 02_ARCHITECTURE.md, 04_MANIFEST_SCHEMA.json
// Capability status enum (from 02_ARCHITECTURE.md Section 3)
export var CapabilityStatus;
(function (CapabilityStatus) {
    CapabilityStatus["PENDING"] = "PENDING";
    CapabilityStatus["SANDBOXING"] = "SANDBOXING";
    CapabilityStatus["VERIFIED"] = "VERIFIED";
    CapabilityStatus["REJECTED"] = "REJECTED";
    CapabilityStatus["QUARANTINED"] = "QUARANTINED";
})(CapabilityStatus || (CapabilityStatus = {}));
// Filesystem constraint enum (from 04_MANIFEST_SCHEMA.json)
export var FilesystemConstraint;
(function (FilesystemConstraint) {
    FilesystemConstraint["READ_ONLY"] = "read_only";
    FilesystemConstraint["NONE"] = "none";
    FilesystemConstraint["TMP_ONLY"] = "tmp_only";
})(FilesystemConstraint || (FilesystemConstraint = {}));
