# Revo Minecraft Server Hub

Painel local de código aberto para iniciar e controlar um servidor **Minecraft Java Edition** no seu computador. A interface Revo tem tema preto e roxo e é servida por `public/index.html`; o executor Node.js em `agent/` controla o processo Java localmente.

> Esta versão inicial é um painel local, não um diretório público de servidores. O controle fica restrito a `127.0.0.1` e não envia os arquivos do mundo para a internet.

## Requisitos

- Node.js 20 ou superior
- Java instalado e disponível como `java` no PATH
- Arquivo oficial do servidor Minecraft Java (`server.jar`)

## Iniciar

1. Baixe o arquivo do servidor na [página oficial do Minecraft](https://www.minecraft.net/download/server) e coloque-o em uma pasta dedicada com o nome `server.jar`.
2. Na pasta deste projeto, execute:

   ```sh
   npm start
   ```

3. Acesse <http://127.0.0.1:4310>.
4. Informe o caminho absoluto da pasta que contém `server.jar`, o endereço para compartilhar e a porta. Salve a configuração.
5. Leia e aceite a [EULA do Minecraft](https://www.minecraft.net/eula) na interface e inicie o servidor.

O executor grava `eula=true` somente após a confirmação explícita, define a porta em `server.properties` e deixa `server-ip` em branco, como recomendado para conexões por rede/roteador.

## Deixar acessível para outras pessoas

Compartilhe o endereço configurado junto com a porta. Para conexões externas, você também precisa configurar o encaminhamento da porta TCP no roteador e permitir a conexão no firewall do computador. O endereço público pode ser diferente do IP local e pode mudar; o painel não configura roteadores, firewalls, DNS ou túneis.

## Segurança e limitações

- O painel escuta somente em `127.0.0.1`, não na rede pública.
- O executor inicia apenas `java -jar server.jar nogui` e não aceita comandos de shell pela interface.
- Use uma pasta dedicada para o servidor; os arquivos do mundo e os dados ficam no seu computador.
- Pare o servidor pelo painel antes de fechar o terminal. Para encerrar, use `Ctrl+C`.
- Esta versão não publica listagens de servidores nem oferece um hub público online.

## Desenvolvimento

```sh
npm test
npm start
```

Versão: `0.1.1`.
