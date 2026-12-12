.PHONY: all build build-rust build-java build-web test test-rust test-java test-web check-arch run-java run-bridge dev-web clean

all: check-arch build test

check-arch:
	python3 scripts/check_architecture.py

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
	npm --prefix apps/web run build

run-java:
	cd java && mvn -pl mateone-interfaces spring-boot:run

run-bridge:
	cd rust && cargo run -p mateone-llm-bridge

dev-web:
	npm --prefix apps/web run dev

clean:
	cd rust && cargo clean
	cd java && mvn clean
	rm -rf apps/web/dist
