# Montador de times para Naruto Online

App local, em português, que recomenda times usando só os ninjas que você tem. Projeto de fã, sem ligação com a Bandai Namco, a Tencent ou a Oasis Games.

## Como rodar

Precisa do [Node.js](https://nodejs.org) 24 ou mais novo.

```
npm install
npm run dev
```

O navegador abre em http://localhost:5173. Na primeira vez é preciso internet: o app baixa os dados aos poucos e guarda na pasta `data`.

## O que ele faz

- **Meus ninjas** e **Minhas invocações**: marque o que você tem.
- **Montador**: escolha PvE, PvP, Ilusão ou Hit kill e veja os 20 melhores times, com corrente, formação e habilidades.
- **Evoluir**: compara os 5 Mains e mostra quais ninjas do ranking mais ajudariam.
- **Exportar tudo / Importar tudo**: leva a sua coleção para outro computador.

## No celular ou em outro computador

O site https://gabrielucasantos.github.io/montador-naruto-online/ é o mesmo app, sem nenhum dado do jogo. No app do computador, clique em **Gerar arquivo do site** e importe o arquivo no site, uma vez por aparelho. Tudo fica guardado só naquele navegador. Não publique esse arquivo: ele tem a sua coleção e os textos do Nexus.

## Dados

Vêm das páginas públicas do [Naruto Online Nexus](https://www.narutoonlinenexus.com), uma requisição por vez. A pasta `data`, com a sua coleção e os dados e imagens baixados, não vai para o repositório: não redistribua esse conteúdo.

As notas são um critério próprio, feito pela leitura automática dos textos. Elas não preveem o resultado das lutas.

## Outros comandos

- `npm test`: testes do motor
- `npm run check`: confere os tipos
- `npm run dados`: baixa tudo de novo
- `npm run site`: gera o site em `dist`
