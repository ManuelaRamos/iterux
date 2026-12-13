[README.md](https://github.com/user-attachments/files/36296097/README.md)
# IterUX

O IterUX é uma aplicação web que utiliza inteligência artificial para auditar a usabilidade, a interface e a acessibilidade de websites. Destina-se a profissionais de UX/UI, equipas de produto e desenvolvimento, ajudando a identificar problemas e oportunidades de melhoria.

**Ver online:** [iterux.netlify.app](https://iterux.netlify.app/)

## Pitch e motion

- **Pitch (30 s):** [Ver vídeo](https://www.loom.com/share/e828b94ab14f42589e8be8895b75aee6)
- **Motion da app:** [Ver motion](https://iterux.netlify.app/iterux_launch_vf).

## O problema

As auditorias UX exigem tempo e conhecimento especializado. O IterUX procura agilizar a identificação de problemas, sem substituir a avaliação humana.

## Como funciona

1. **Input:** o utilizador introduz os URLs ou o HTML a analisar.
2. **IA:** o sistema recolhe evidências visuais e estruturais, executa verificações automáticas de acessibilidade e recorre ao Gemini para a análise UX/UI.
3. **Output:** apresenta um relatório estruturado com problemas identificados e recomendações de melhoria, exportável em HTML.

## Stack e decisões técnicas

- **Frontend:** HTML, CSS e JavaScript puro, para manter a aplicação simples e sem frameworks.
- **Backend e IA:** Node.js, Netlify Functions e API Gemini, para processar auditorias sem expor a chave no frontend.
- **Auditoria:** Playwright, Chromium e axe-core, para complementar a IA com evidências visuais e verificações de acessibilidade.
- **Deploy:** Netlify, para centralizar o alojamento e as funções serverless.

## Como correr localmente

Com Node.js 20 ou superior, clonar o repositório, instalar as dependências e configurar `GEMINI_KEY` num ficheiro `.env` local, sem o versionar.

```bash
npm install
npx netlify-cli dev
```

Abrir o endereço local indicado no terminal.

## Testes e próximos passos

- Corrigir as falhas na execução das auditorias reais.
- Validar a análise desktop e mobile, a barra de progresso e a exportação HTML.
- Comparar os resultados automáticos com avaliações manuais de UX e acessibilidade.

## Autor

Manuela Ramos
