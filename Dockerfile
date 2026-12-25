FROM node:22-slim AS ui
WORKDIR /ui
COPY ui/package.json ui/package-lock.json ./
RUN npm ci
COPY ui/ ./
RUN npm run build

FROM rust:1-bookworm AS server
WORKDIR /app
COPY Cargo.toml Cargo.lock ./
COPY crates crates
COPY --from=ui /ui/dist ui/dist
RUN cargo build --release --locked -p xmrsc-server

FROM debian:bookworm-slim
COPY --from=server /etc/ssl/certs/ca-certificates.crt /etc/ssl/certs/ca-certificates.crt
COPY --from=server /app/target/release/xmrsc /usr/local/bin/xmrsc
USER nobody
ENV HOST=0.0.0.0 PORT=8080 TRUST_PROXY=1
EXPOSE 8080
CMD ["xmrsc"]
