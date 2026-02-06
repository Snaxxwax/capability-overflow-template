// Semver utilities for deterministic version resolution
// Phase B.3: Deterministic Resolution
// No external dependencies - pure implementation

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
export function parseSemVer(version: string): SemVer | null {
    const match = version.match(/^(\d+)\.(\d+)\.(\d+)(?:-(.+))?$/);
    if (!match) return null;
    return {
        major: parseInt(match[1], 10),
        minor: parseInt(match[2], 10),
        patch: parseInt(match[3], 10),
        prerelease: match[4],
    };
}

/**
 * Compare two versions. Returns:
 *  -1 if a < b
 *   0 if a == b
 *   1 if a > b
 */
export function compareSemVer(a: SemVer, b: SemVer): number {
    if (a.major !== b.major) return a.major - b.major > 0 ? 1 : -1;
    if (a.minor !== b.minor) return a.minor - b.minor > 0 ? 1 : -1;
    if (a.patch !== b.patch) return a.patch - b.patch > 0 ? 1 : -1;
    // Prerelease: version without prerelease > version with prerelease
    if (a.prerelease && !b.prerelease) return -1;
    if (!a.prerelease && b.prerelease) return 1;
    if (a.prerelease && b.prerelease) {
        return a.prerelease.localeCompare(b.prerelease);
    }
    return 0;
}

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
export function satisfiesRange(version: string, range: string): boolean {
    if (range === '*') return true;

    const parsed = parseSemVer(version);
    if (!parsed) return false;

    // Exact match
    if (!range.startsWith('^') && !range.startsWith('~') &&
        !range.startsWith('>') && !range.startsWith('<')) {
        const rangeParsed = parseSemVer(range);
        if (!rangeParsed) return false;
        return compareSemVer(parsed, rangeParsed) === 0;
    }

    // Caret range: ^1.2.3 means >=1.2.3 and <2.0.0 (for major >= 1)
    if (range.startsWith('^')) {
        const base = parseSemVer(range.slice(1));
        if (!base) return false;

        // Must be same major version
        if (parsed.major !== base.major) return false;

        // Must be >= the base version
        if (parsed.minor < base.minor) return false;
        if (parsed.minor === base.minor && parsed.patch < base.patch) return false;

        return true;
    }

    // Tilde range: ~1.2.3 means >=1.2.3 and <1.3.0
    if (range.startsWith('~')) {
        const base = parseSemVer(range.slice(1));
        if (!base) return false;

        // Must be same major and minor
        if (parsed.major !== base.major) return false;
        if (parsed.minor !== base.minor) return false;

        // Must be >= patch
        if (parsed.patch < base.patch) return false;

        return true;
    }

    // >= comparison
    if (range.startsWith('>=')) {
        const base = parseSemVer(range.slice(2));
        if (!base) return false;
        return compareSemVer(parsed, base) >= 0;
    }

    // > comparison
    if (range.startsWith('>') && !range.startsWith('>=')) {
        const base = parseSemVer(range.slice(1));
        if (!base) return false;
        return compareSemVer(parsed, base) > 0;
    }

    // <= comparison
    if (range.startsWith('<=')) {
        const base = parseSemVer(range.slice(2));
        if (!base) return false;
        return compareSemVer(parsed, base) <= 0;
    }

    // < comparison
    if (range.startsWith('<') && !range.startsWith('<=')) {
        const base = parseSemVer(range.slice(1));
        if (!base) return false;
        return compareSemVer(parsed, base) < 0;
    }

    return false;
}

/**
 * Sort versions descending (highest first).
 */
export function sortVersionsDescending(versions: string[]): string[] {
    return [...versions].sort((a, b) => {
        const aParsed = parseSemVer(a);
        const bParsed = parseSemVer(b);
        if (!aParsed && !bParsed) return 0;
        if (!aParsed) return 1;
        if (!bParsed) return -1;
        return compareSemVer(bParsed, aParsed);  // Descending
    });
}
