// Gauntlet Protocol - Static Validation
// Source: 05_GAUNTLET_PROTOCOL.md Phase 1

// Forbidden imports (from 05_GAUNTLET_PROTOCOL.md)
const FORBIDDEN_IMPORTS = [
    'os',
    'sys',
    'subprocess',
    'socket',
    'requests',
    'urllib',
    'urllib3',
    'http',
    'ftplib',
    'smtplib',
    'telnetlib',
    'xmlrpc',
    'pickle',
    'importlib',
    'pty',
] as const;

const IMPORT_PATTERNS = FORBIDDEN_IMPORTS.map((mod) => new RegExp(
    `(?:^|\\n)\\s*(?:import\\s+${mod}|from\\s+${mod}\\s+import)`,
    'm'
));

export interface StaticValidationResult {
    valid: boolean;
    errors: string[];
}

/**
 * Check for forbidden imports in Python code.
 */
export function checkForbiddenImports(code: string): StaticValidationResult {
    const errors: string[] = [];

    for (let i = 0; i < FORBIDDEN_IMPORTS.length; i++) {
        if (IMPORT_PATTERNS[i].test(code)) {
            errors.push(`Forbidden import: ${FORBIDDEN_IMPORTS[i]}`);
        }
    }

    return {
        valid: errors.length === 0,
        errors,
    };
}

/**
 * Check that code exposes a `run` function.
 */
export function checkRunEntrypoint(code: string): StaticValidationResult {
    // Match: def run(
    const runPattern = /(?:^|\n)\s*def\s+run\s*\(/m;
    const valid = runPattern.test(code);

    return {
        valid,
        errors: valid ? [] : ['Code does not expose a `run` function'],
    };
}

/**
 * Full static validation (Phase 1).
 */
export function staticValidation(code: string): StaticValidationResult {
    const importCheck = checkForbiddenImports(code);
    const runCheck = checkRunEntrypoint(code);

    return {
        valid: importCheck.valid && runCheck.valid,
        errors: [...importCheck.errors, ...runCheck.errors],
    };
}
