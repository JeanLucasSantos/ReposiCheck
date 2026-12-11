FROM node:24-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production
ENV REPOSICHECK_AMBIENTE=remoto
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY demo/estoque.mjs demo/remanejamento.mjs demo/editar-exposicao.mjs demo/avisos.mjs demo/transporte.mjs demo/servidor.mjs demo/painel.html demo/painel.css demo/painel.js ./demo/
COPY assets/logo_previa.png ./assets/
USER 1000:1000
EXPOSE 8080
CMD ["npm", "start"]
