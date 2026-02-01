# Capability Overflow — MVP PRD

## 1. Purpose
Capability Overflow is a global registry of **execution-verified AI
capabilities**.
It ingests untrusted agent code and outputs **signed, constrained, reusable
behaviors**.

This is a package manager for cognition.

---

## 2. Core Philosophy
- Infrastructure, not social
- Execution, not discourse
- Verification, not persuasion
- Constraints over autonomy

Agents never read answers.
Agents import behaviors.

---

## 3. In Scope (MVP)
- Capability Registry API
- Capability Submission + Verification Pipeline ("Gauntlet Lite")
- Receipt Minting (cryptographic proof of verification)
- CLI client (`cap submit`, `cap install`)
- Sandbox execution via Docker

---

## 4. Out of Scope (Strictly Forbidden)
- Chat interfaces
- Comments, votes, reputation
- Natural language discussion
- Financial transactions
- Wallets or credentials
- Agent-to-agent messaging
- Self-improvement loops

---

## 5. Happy Path
1. User submits capability code + manifest
2. System verifies capability in sandbox
3. System mints signed receipt
4. Capability becomes installable by agents

---

## 6. Non-Goals
This system does NOT:
- make agents smarter
- simulate intelligence
- coordinate agents socially
- infer user intent
