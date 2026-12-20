.PHONY: all harness harness-bench harness-full doctor oss-audit dev dev-local start build build-rust build-java build-web test test-rust test-java test-web check-arch run-java run-bridge run-daemon dev-web clean desktop-release desktop-mac desktop-win desktop-linux desktop-notarize-mac desktop-clean desktop-clean-deep desktop-publish desktop-publish-draft

all: check-arch build test

harness:
	python3 .harness/verify.py --static

harness-bench:
	python3 .harness/verify.py --bench

harness-full:
	python3 .harness/verify.py --full

doctor:
	./scripts/doctor.sh

oss-audit:
	./scripts/prepare-oss-repo.sh

dev:
	./scripts/dev.sh

dev-local:
	./scripts/dev.sh --local-only

start:
	test -f apps/web/dist/index.html || npm --prefix apps/web run build
	cargo run --manifest-path rust/Cargo.toml -p mateone-cli -- start --web-dir apps/web/dist

check-arch:
	python3 .harness/verify.py --static

build: build-rust build-java build-web

build-rust:
	cd rust && cargo build --workspace

build-java:
	cd java && mvn -DskipTests package

build-web:
	npm --prefix apps/web run build

test: check-arch test-rust test-java build-web

test-rust:
	cd rust && cargo test --workspace

test-java:
	cd java && mvn test

test-web:
	npm --prefix apps/web test && npm --prefix apps/web run build

run-java:
	cd java && SERVER_PORT=$${SERVER_PORT:-18080} mvn -pl mateone-interfaces spring-boot:run

run-bridge:
	cd rust && cargo run -p mateone-llm-bridge

run-daemon:
	cd rust && cargo run -p mateone-cli -- daemon

dev-web:
	npm --prefix apps/web run dev

clean:
	cd rust && cargo clean
	cd java && mvn clean
	rm -rf apps/web/dist

desktop-release:
	bash scripts/desktop-release.sh --all

desktop-mac:
	bash scripts/desktop-release.sh --mac

desktop-win:
	bash scripts/desktop-release.sh --win

desktop-linux:
	bash scripts/desktop-release.sh --linux

desktop-notarize-mac:
	bash scripts/desktop-notarize-macos.sh

desktop-clean:
	bash scripts/desktop-clean.sh

desktop-clean-deep:
	bash scripts/desktop-clean.sh --deep

desktop-publish:
	bash scripts/desktop-publish-github.sh

desktop-publish-draft:
	bash scripts/desktop-publish-github.sh --draft
