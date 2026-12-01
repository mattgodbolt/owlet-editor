.PHONY: default
default: help

NPM_UPDATED=node_modules/.npm-updated
NPM?=$(shell which npm 2>/dev/null || echo .npm-not-found)
.npm-not-found:
	@echo "Could not find npm on the path. Please install"
	@exit 1

.PHONY: help
help:  ## Shows this help
	@grep -E '^[0-9a-zA-Z_-]+:.*?## .*$$' $(MAKEFILE_LIST) | sort | awk 'BEGIN {FS = ":.*?## "}; {printf "\033[36m%-20s\033[0m %s\n", $$1, $$2}'

.PHONY: prereqs
prereqs: $(NPM_UPDATED) roms

$(NPM_UPDATED): package.json
	$(NPM) install --production=false
	@touch $@

.PHONY: roms
ROM_DIR:=./node_modules/jsbeeb/public/roms
# The GXR ROM is not ours to keep in the repo, so it is fetched once into a cache outside node_modules (where CI can
# keep it between runs), checked against its hash, and copied into jsbeeb's roms directory. npm replaces that directory
# when it installs another jsbeeb version, so the copy rule below has to run again after one. It comes from
# bbc.xania.org, which also serves jsbeeb's mirrors, under a name that holds its hash.
ROM_CACHE:=.cache/roms
GXR_SHA256:=d434f9288b737907c1937cf72e34bed51c1e07e6e31b422ae7922bc3063e4f5e
GXR_URL:=https://bbc.xania.org/archive/roms/gxr/gxr-$(GXR_SHA256).rom
GXR_CACHED:=$(ROM_CACHE)/gxr-$(GXR_SHA256).rom
roms: $(ROM_DIR)/gxr.rom

# The hash is in the name, so a new expected hash is a new file that has to be fetched and checked.
$(GXR_CACHED):
	@mkdir -p $(dir $@)
	curl -fsSL --retry 5 --retry-delay 3 --retry-all-errors --connect-timeout 20 --max-time 120 -o $@.tmp $(GXR_URL) || { rm -f $@.tmp; exit 1; }
	@node -e 'const h=require("crypto").createHash("sha256").update(require("fs").readFileSync(process.argv[1])).digest("hex"); if (h !== process.argv[2]) { console.error("gxr.rom: expected sha256 " + process.argv[2] + " but got " + h); process.exit(1); }' $@.tmp $(GXR_SHA256) || { rm -f $@.tmp; exit 1; }
	mv $@.tmp $@

# Order-only on npm: installing must come first, but a newer install is no reason to copy the ROM again.
$(ROM_DIR)/gxr.rom: $(GXR_CACHED) | $(NPM_UPDATED)
	@mkdir -p $(ROM_DIR)
	cp $< $@

.PHONY: build
build: prereqs  ## Builds the project
	$(NPM) run build

.PHONY: lint
lint: prereqs  ## Checks if the source currently matches code conventions
	$(NPM) run lint

.PHONY: lint-fix
lint-fix: prereqs  ## Checks if everything matches code conventions & fixes those which are trivial to do so
	$(NPM) run lint-fix

.PHONY: format-check
format-check: prereqs  ## Checks that Prettier would not change any file
	$(NPM) run format:check

.PHONY: test
test: prereqs  ## Runs the tests
	$(NPM) run test
	@echo Tests pass

.PHONY: e2e
e2e: prereqs  ## Builds the page and drives it in a browser (Playwright; npx playwright install chromium first)
	$(NPM) run e2e

.PHONY: check
check: test lint-fix  ## Runs all checks required before committing (fixing trivial things automatically)

.PHONY: ci-check
ci-check: test lint format-check build  ## What CI runs: the pre-commit checks, failing instead of fixing, and a build as the deploy does it

.PHONY: clean
clean:  ## Cleans up everything
	rm -rf node_modules .*-updated .*-bin .cache dist test-results playwright-report

.PHONY: run
run: prereqs  ## Runs a local version on port 8080
	$(NPM) run dev

HASH := $(shell git rev-parse HEAD)
.PHONY: dist
dist: export NODE_ENV=production
dist: prereqs build  ## Creates a distribution
	echo $(HASH) > dist/git_hash
