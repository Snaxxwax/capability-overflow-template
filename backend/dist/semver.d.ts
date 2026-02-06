/**
 * Parsed semver version.
 */
export interface SemVer {
    major: number;
    minor: number;
    patch: number;
    prerelease?: string;
}
/**
 * Parse a version string into SemVer components.
 * @returns null if invalid
 */
export declare function parseSemVer(version: string): SemVer | null;
/**
 * Compare two versions. Returns:
 *  -1 if a < b
 *   0 if a == b
 *   1 if a > b
 */
export declare function compareSemVer(a: SemVer, b: SemVer): number;
/**
 * Check if version satisfies a version range.
 * Supported ranges:
 *   *        - any version
 *   1.2.3    - exact match
 *   ^1.2.3   - compatible (same major, >= minor.patch)
 *   ~1.2.3   - approximate (same major.minor, >= patch)
 *   >=1.2.3  - greater than or equal
 *   >1.2.3   - greater than
 *   <=1.2.3  - less than or equal
 *   <1.2.3   - less than
 */
export declare function satisfiesRange(version: string, range: string): boolean;
/**
 * Sort versions descending (highest first).
 */
export declare function sortVersionsDescending(versions: string[]): string[];
