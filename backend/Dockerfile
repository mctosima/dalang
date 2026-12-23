# One static Go binary in an empty image: no shell, no package manager, not root.
FROM golang:1.26-alpine AS build
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY main.go ./
COPY internal ./internal
RUN CGO_ENABLED=0 GOOS=linux go build -trimpath -ldflags="-s -w" -o /dalang .

FROM scratch
COPY --from=build /etc/ssl/certs/ca-certificates.crt /etc/ssl/certs/ca-certificates.crt
COPY --from=build /dalang /dalang
USER 65532:65532
ENV HOST=0.0.0.0 PORT=3109 DB_PATH=/data/dalang.sqlite
EXPOSE 3109
HEALTHCHECK --interval=30s --timeout=5s --retries=3 CMD ["/dalang", "health"]
ENTRYPOINT ["/dalang"]
