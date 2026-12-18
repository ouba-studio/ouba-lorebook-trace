FROM node:22-alpine
WORKDIR /app
COPY package.json LICENSE README.md ./
COPY src ./src
COPY bin ./bin
LABEL org.opencontainers.image.source="https://github.com/ouba-studio/ouba-lorebook-trace"
LABEL org.opencontainers.image.description="Zero-dependency recursive lorebook trigger & World-Info dependency debugger MCP server"
LABEL org.opencontainers.image.licenses="MIT"
LABEL io.modelcontextprotocol.server.name="io.github.ouba-studio/ouba-lorebook-trace"
ENTRYPOINT ["node", "bin/mcp-server.mjs"]
