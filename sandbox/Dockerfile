# HANDY M0 Isolated Sandbox Image
# Includes Node 24, pnpm, Git, SQLite, and Playwright Chromium runtime
FROM mcr.microsoft.com/playwright:v1.49.1-noble

ENV DEBIAN_FRONTEND=noninteractive
ENV CI=true
ENV NEXT_TELEMETRY_DISABLED=1

RUN apt-get update && apt-get install -y --no-install-recommends \
    git \
    sqlite3 \
    curl \
    ca-certificates \
  && rm -rf /var/lib/apt/lists/*

# Enable corepack / pnpm
RUN corepack enable && corepack prepare pnpm@10.4.1 --activate

WORKDIR /workspace

CMD ["/bin/bash"]
