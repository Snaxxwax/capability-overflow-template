"""
cflow_lint.py
AST-based static guardrail to prevent network bypass.
"""
import ast
import sys

FORBIDDEN_MODULES = {
    "urllib",
    "urllib3",
    "http",
    "requests",
    "socket",
    "ftplib",
    "smtplib",
    "telnetlib",
    "xmlrpc",
    "subprocess",
    "importlib",
    "pty",
}

ALLOWED_CUSTOM = {"cflow_http", "cflow_redact", "time_shim"}


class ImportChecker(ast.NodeVisitor):
    def __init__(self) -> None:
        self.errors = []

    def visit_Import(self, node: ast.Import) -> None:
        for alias in node.names:
            self._check(alias.name, node.lineno)
        self.generic_visit(node)

    def visit_ImportFrom(self, node: ast.ImportFrom) -> None:
        if node.module:
            self._check(node.module, node.lineno)
        self.generic_visit(node)

    def visit_Call(self, node: ast.Call) -> None:
        # __import__("module")
        if isinstance(node.func, ast.Name) and node.func.id == "__import__":
            if node.args and isinstance(node.args[0], ast.Constant) and isinstance(node.args[0].value, str):
                self._check(node.args[0].value, node.lineno)

        # importlib.import_module("module")
        if isinstance(node.func, ast.Attribute) and node.func.attr == "import_module":
            if isinstance(node.func.value, ast.Name) and node.func.value.id == "importlib":
                if node.args and isinstance(node.args[0], ast.Constant) and isinstance(node.args[0].value, str):
                    self._check(node.args[0].value, node.lineno)

        self.generic_visit(node)

    def _check(self, module_name: str, lineno: int) -> None:
        root = module_name.split(".")[0]
        if root in FORBIDDEN_MODULES and root not in ALLOWED_CUSTOM:
            self.errors.append(f"Line {lineno}: Forbidden import '{module_name}'. Use 'cflow_http' for networking.")


def check_file(path: str) -> None:
    with open(path, "r", encoding="utf-8") as f:
        tree = ast.parse(f.read(), filename=path)

    checker = ImportChecker()
    checker.visit(tree)

    if checker.errors:
        print(f"FAIL: {path}")
        for err in checker.errors:
            print(f"  - {err}")
        sys.exit(1)

    print(f"OK: {path}")


if __name__ == "__main__":
    if len(sys.argv) < 2:
        print("Usage: python cflow_lint.py <file.py>")
        sys.exit(1)
    check_file(sys.argv[1])
