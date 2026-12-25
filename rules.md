# Development rules

dev-rules extends pstack. pstack decides how to design, write, debug and verify code. dev-rules adds the rules below. Its hooks and CI also check the Git rules (branches, PRs, commits, merges), and when they stop an operation they say why and what to do instead.

1. Work in poteto-mode: load the skill at the start of any work and follow its playbook. If the Skill tool refuses it, read its SKILL.md.
2. PRs into `{release}` are the operator's items. Stop at merge-ready, in every pstack playbook. A human merges them.
