# xhu gaming server – bygger på Fedora bootc (server, inget skrivbord)
ARG BASE_IMAGE=quay.io/fedora/fedora-bootc:43
ARG VARIANT=

FROM scratch AS ctx
COPY build_files /build_files
COPY system_files /system_files

FROM ${BASE_IMAGE}
ARG VARIANT

RUN --mount=type=bind,from=ctx,source=/,target=/ctx \
    cp -a /ctx/system_files/. / && \
    bash /ctx/build_files/build.sh && \
    if [ "$VARIANT" = nvidia ]; then bash /ctx/build_files/nvidia.sh; fi && \
    rm -rf /var/cache/* /var/log/* /var/lib/dnf && \
    bootc container lint
