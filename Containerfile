# xhu gaming server: uCore (Fedora CoreOS) med lång-stöd-kärna och NVIDIA:s
# LTS-drivrutin (580), den sista som stöder GTX 980M.
FROM docker.io/library/golang:1.27 AS bygg
ARG VERSION=dev
WORKDIR /src
COPY server/ .
RUN go test ./... && CGO_ENABLED=0 go build -trimpath -ldflags "-s -w -X main.version=${VERSION}" -o /xhu-server .

FROM ghcr.io/ublue-os/ucore-minimal:lts-nvidia-lts
COPY --from=bygg /xhu-server /usr/bin/xhu-server
COPY system/ /
COPY bygg.sh /tmp/bygg.sh
RUN bash /tmp/bygg.sh && rm -rf /tmp/* /var/cache/* /var/log/* && bootc container lint
