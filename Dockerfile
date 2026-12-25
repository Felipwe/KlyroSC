FROM node:22-slim AS ui
WORKDIR /ui
COPY ui/package.json ui/package-lock.json ./
RUN npm ci
COPY ui/ ./
RUN npm run build

FROM rust:1-slim-bookworm AS server
RUN apt-get update && apt-get install -y --no-install-recommends cmake make gcc g++ perl
WORKDIR /app
COPY Cargo.toml Cargo.lock ./
COPY crates crates
COPY --from=ui /ui/dist ui/dist
RUN cargo build --release --locked -p xmrsc-server

FROM debian:bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates && rm -rf /var/lib/apt/lists/* \
    && useradd --system xmrsc
COPY --from=server /app/target/release/xmrsc /usr/local/bin/xmrsc
USER xmrsc
ENV HOST=0.0.0.0 PORT=8080 TRUST_PROXY=1
EXPOSE 8080
CMD ["xmrsc"]
