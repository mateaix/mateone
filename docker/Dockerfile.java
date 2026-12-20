# syntax=docker/dockerfile:1
FROM maven:3.10.2-eclipse-temurin-27 AS builder
WORKDIR /build/java
COPY java/pom.xml ./pom.xml
COPY java/mateone-domain/pom.xml ./mateone-domain/pom.xml
COPY java/mateone-application/pom.xml ./mateone-application/pom.xml
COPY java/mateone-infrastructure/pom.xml ./mateone-infrastructure/pom.xml
COPY java/mateone-interfaces/pom.xml ./mateone-interfaces/pom.xml
COPY java ./
RUN mvn -B -DskipTests package

FROM eclipse-temurin:21-jre-alpine AS runtime
WORKDIR /app
COPY --from=builder /build/java/mateone-interfaces/target/mateone-interfaces-*.jar /app/mateone-control-plane.jar
EXPOSE 8080
ENTRYPOINT ["java", "-jar", "/app/mateone-control-plane.jar"]
