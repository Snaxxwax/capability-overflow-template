// Capability Overflow Shared Types
// Source: 02_ARCHITECTURE.md, 04_MANIFEST_SCHEMA.json
export var CapabilityStatus;
(function (CapabilityStatus) {
    CapabilityStatus["PENDING"] = "PENDING";
    CapabilityStatus["SANDBOXING"] = "SANDBOXING";
    CapabilityStatus["VERIFIED"] = "VERIFIED";
    CapabilityStatus["REJECTED"] = "REJECTED";
    CapabilityStatus["QUARANTINED"] = "QUARANTINED";
})(CapabilityStatus || (CapabilityStatus = {}));
export var FilesystemConstraint;
(function (FilesystemConstraint) {
    FilesystemConstraint["READ_ONLY"] = "read_only";
    FilesystemConstraint["NONE"] = "none";
    FilesystemConstraint["TMP_ONLY"] = "tmp_only";
})(FilesystemConstraint || (FilesystemConstraint = {}));
