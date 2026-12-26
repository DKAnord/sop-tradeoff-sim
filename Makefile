.PHONY: check test

check:
	node scripts/check.mjs

test:
	node --test --test-concurrency=1 tests/*.test.mjs
