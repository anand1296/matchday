# syntax=docker/dockerfile:1

# 1) Build the web app.
FROM node:22-alpine AS web
WORKDIR /src
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build:web

# 2) Build the Go server (static binary).
FROM golang:1.24-alpine AS api
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY . .
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /out/matchday ./cmd/server

# 3) Tiny runtime image running as a non-root user.
FROM gcr.io/distroless/static-debian12:nonroot
WORKDIR /app
COPY --from=api /out/matchday /app/matchday
COPY --from=web /src/dist /app/dist
ENV STATIC_DIR=/app/dist ADDR=:8080
EXPOSE 8080
USER nonroot
ENTRYPOINT ["/app/matchday"]
