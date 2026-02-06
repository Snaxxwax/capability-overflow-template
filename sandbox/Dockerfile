FROM python:3.11-slim

# Non-root user for security
RUN useradd -m -s /bin/bash sandbox
USER sandbox
WORKDIR /home/sandbox

# No network, minimal env
ENV PYTHONDONTWRITEBYTECODE=1
ENV PYTHONUNBUFFERED=1

# Capability Overflow sandbox helpers
COPY cflow_http.py /home/sandbox/cflow_http.py
COPY cflow_redact.py /home/sandbox/cflow_redact.py
COPY cflow_lint.py /home/sandbox/cflow_lint.py
COPY time_shim.py /home/sandbox/time_shim.py
