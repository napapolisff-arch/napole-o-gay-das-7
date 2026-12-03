# StumbleByte Multiplayer para Render

Servidor independente, feito para um cliente Unity ou outro cliente WebSocket. Jogadores do mundo todo conectam-se ao mesmo serviço Render, compartilham salas, movimento, chat e nick.

## Deploy no Render

1. Crie um Web Service no Render e envie este ZIP ou conecte um repositório Git.
2. O Render detecta `render.yaml`; se configurar manualmente, use:
   - Build Command: `npm ci`
   - Start Command: `npm start`
   - Health Check Path: `/health`
3. O Render fornece `PORT` automaticamente.
4. Para bot Discord, crie `DISCORD_TOKEN` em Environment Variables. Nunca coloque o token no código ou no ZIP.

O endereço WebSocket será `wss://SEU-SERVICO.onrender.com`. O health check será `https://SEU-SERVICO.onrender.com/health`.

## Protocolo WebSocket

Conecte-se com:

```text
wss://SEU-SERVICO.onrender.com/?nick=Cub&room=world
```

Se o cliente abrir o jogo sem enviar `nick`, o backend atribui automaticamente `gg./sgbesty`. Esse valor pode ser alterado pela variável `DEFAULT_NICK` no Render. O evento `welcome` informa `defaultNickApplied: true` quando o nome foi aplicado automaticamente.

Eventos enviados pelo cliente:

```json
{"type":"setnick","nick":"NovoNick"}
{"type":"move","x":10,"y":3,"z":0}
{"type":"join_room","room":"world"}
{"type":"chat","text":"olá"}
{"type":"ping"}
```

Eventos recebidos: `welcome`, `player_joined`, `player_left`, `player_updated`, `player_moved`, `nick_set`, `room_joined`, `chat`, `pong` e `error`.

## Discord

Com `DISCORD_TOKEN` configurado, o bot permanece conectado no mesmo processo e aceita:

```text
!setnick PLAYER_ID Novo Nick
```

O `PLAYER_ID` aparece no evento `welcome`. O comando altera o nick do jogador online e notifica os demais jogadores da sala.

## Importante sobre “sempre ligado”

O serviço precisa usar um plano Render que mantenha o processo ativo. Instâncias gratuitas podem dormir após inatividade e não são adequadas para servidor multiplayer/bot 24 horas. Este projeto mantém o estado das salas em memória e usa uma única instância; ao reiniciar ou fazer deploy, jogadores são desconectados e as salas são limpas.

Para produção, adicione banco compartilhado, autenticação real, rate limiting, validação de estado do jogo, logs, moderação e múltiplas instâncias com Redis/pub-sub. Não use este servidor para acessar ou substituir serviços proprietários de terceiros.
