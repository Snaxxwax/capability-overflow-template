export interface StaticValidationResult {
    valid: boolean;
    errors: string[];
}
/**
 * Check for forbidden imports in Python code.
 */
export declare function checkForbiddenImports(code: string): StaticValidationResult;
/**
 * Check that code exposes a `run` function.
 */
export declare function checkRunEntrypoint(code: string): StaticValidationResult;
/**
 * Full static validation (Phase 1).
 */
export declare function staticValidation(code: string): StaticValidationResult;
