---
name: clicklocal-task
description: Executa uma task rastreada no board ClickLocal "PDF mcp" (tools clicklocal_*). Use sempre que o pedido citar "task", "tarefa", "card" ou um número de item (ex.: "faça a 506"), ou pedir para implementar, corrigir, continuar, checar ou fechar algo rastreado no board. Obrigatório: o card reflete o andamento do trabalho do começo ao fim (coluna, se o board tiver uma adequada, e comentário). O tempo gasto é medido com o timer do card. Uma task sem o card atualizado e sem o timer parado NÃO está concluída.
---

# Executar uma task via ClickLocal

Neste projeto, "task" sem mais contexto se refere a um **card do ClickLocal**.

## Regras inegociáveis

O card é o registro oficial do trabalho. Estas regras valem mesmo que a tarefa seja
pequena, que o usuário não as mencione ou que você esteja com pressa:

1. **Antes de editar qualquer arquivo**, sinalize no card que o trabalho começou:
   mova-o para a coluna de andamento, se o board tiver uma.
2. **Antes de encerrar o turno**, o card precisa refletir o estado atual: na coluna
   que corresponde ao resultado, se existir, **e** com um comentário novo
   descrevendo o que foi feito.
3. **Nunca diga "pronto", "concluído" ou equivalente** ao usuário sem ter feito o
   passo 5 (Fechar) e conferido o resultado. Se o passo 5 não aconteceu, a task
   não terminou.
4. Se a tarefa for interrompida, falhar ou ficar bloqueada, o card **também** é
   atualizado (comentário + coluna). Parar em silêncio não é opção.
5. **O tempo é sempre medido**: o timer do card roda enquanto você trabalha nele e
   **nunca** pode ficar rodando ao encerrar o turno (ver "Tempo gasto").
6. **Nunca apague board, coluna ou card sem um pedido explícito do usuário** para
   aquela exclusão. Nem para "limpar", nem para recriar. Para tirar um card do
   caminho, arquive-o. Exclusões vão para a lixeira, mas o pedido vem antes.

## 0. Localizar o board

O board de trabalho é **"PDF mcp"**. Não assuma o ID: chame
`clicklocal_list_boards` e confirme pelo nome antes de listar cards. Depois use
`clicklocal_get_board` para conferir os IDs das colunas, que podem mudar.

Para ver só as colunas, use `clicklocal_get_board({ boardId, cardMode: "columns" })`:
cada coluna traz a **categoria** (`todo`, `doing`, `done`), que já indica a etapa.
Cada board tem suas próprias colunas, e nem todo board tem as mesmas. Identifique
quais representam **não iniciado**, **em andamento**, **em validação** e
**concluído** (por exemplo `TO-DO`, `In-progress`, `Testing`, `Done` ou equivalentes
como "Fazendo" e "Revisão"). Use as que existirem; **se o board não tiver uma coluna
adequada para o estado, não force nem crie colunas**: registre o estado em
comentário.

## 1. Ler o card

`clicklocal_get_card({ cardId })` com o ID citado. Se o pedido não trouxer ID,
busque (`clicklocal_search_cards`) e confirme com o usuário qual card. Se o pedido
for "pegue a próxima task", use `clicklocal_next_task({ boardId })`.

Leia tudo: título, descrição, subtarefas, dependências e comentários
(`clicklocal_list_comments`). Se `dependencies.blocked` for true, veja "Card bloqueado".
Se o escopo estiver solto, defina-o a partir da descrição e do código atual e
registre a decisão no comentário final, não em silêncio.

## 2. Começar

Antes de tocar em código, atualize o card para mostrar que o trabalho começou:

- inicie o timer do card (veja "Tempo gasto"), depois de mover o card;
- se houver coluna de andamento, mova-o para ela:
  `clicklocal_update_card({ cardId, columnId: <id da coluna de andamento> })`, e
  confira que o `columnId` mudou de fato (se falhou, repita);
- se não houver, ou se o card já estiver nela, adicione um comentário curto
  (`clicklocal_add_comment`) dizendo que o trabalho começou e qual é o plano.

## Modelo e esforço

Cada card termina com uma linha de sugestão:

```
**Suggested:** model=<haiku|sonnet|opus> · effort=<low|medium|high|xhigh>
```

- **Ao ler o card (passo 1)**, procure essa linha. Se o modelo ou o esforço da
  sessão atual forem diferentes, avise o usuário **antes de começar** e sugira a
  troca (pelo seletor de modelo e esforço do app ou com `/model`). Não troque por
  conta própria; se o usuário mandar seguir assim mesmo, siga.
- **Card sem a linha:** estime pela tabela abaixo e registre a sugestão no
  comentário de início.
- **Ao criar cards novos**, sempre inclua a linha `Suggested:` no fim da descrição.

| Sugestão | Quando usar |
|---|---|
| `haiku · low` | Mudanças mecânicas: docs simples, templates, configs triviais, ajustes pontuais de texto |
| `sonnet · medium` | Features padrão de UI, CRUD de páginas, i18n, CI, testes, docs mais longas |
| `opus · high` | Arquitetura e partes delicadas: scaffold/IPC, formato de arquivo, tinta e entrada da caneta, renderização, export, laço/recorte, port de bibliotecas, design system |
| `opus · xhigh` | Alto risco ou investigação difícil: bug intermitente de entrada/render, migração de schema com risco de perda de dados |

## Tempo gasto

O timer mede o tempo real de trabalho no card. Ele roda no servidor e aparece ao vivo
no board. Só um timer roda por vez em todo o ClickLocal.

- **Iniciar:** logo depois de sinalizar o início (passo 2), chame
  `clicklocal_start_timer({ cardId })`.
- **Pausar:** pare o timer (`clicklocal_stop_timer({ cardId })`) sempre que o trabalho
  parar de verdade: ao fazer uma pergunta ao usuário e esperar a resposta, ao ficar
  bloqueado por algo externo, ou antes de qualquer espera longa. Tempo ocioso não é
  tempo de trabalho.
- **Retomar:** ao voltar a trabalhar no card, chame `clicklocal_start_timer` de novo.
  Cada trecho vira um registro de tempo próprio, e o total do card é a soma deles.
- **Parar:** em **todo** encerramento (concluído, validação, bloqueio ou falha), pare o
  timer **antes** de responder ao usuário. Nunca termine o turno com timer rodando.
- **Conflito:** se `start_timer` falhar por já haver outro timer rodando, **não** use
  `stopOthers` (pode ser o timer de uma pessoa trabalhando em outro card). Anote a hora
  de início (`date -u +%Y-%m-%dT%H:%M:%SZ`) e, ao final, registre o trecho com
  `clicklocal_log_time_entry({ cardId, startedAt, durationMs, note })`.
- Para subtarefas (cards filhos), o tempo vai no card em que o trabalho foi feito.
- Se o card pertencer ao Azure DevOps e a tool recusar, siga sem timer e diga isso no
  comentário final.

## 3. Implementar

Fique dentro do que o card pede e siga as convenções do projeto. Em card de bug,
investigue a causa raiz antes de corrigir.

Em trabalho longo, registre o andamento com `clicklocal_add_comment` a cada marco
relevante (decisão tomada, bloqueio, parte entregue), para que o card reflita o
estado atual do código mesmo que a sessão seja interrompida.

## 4. Validar

Rode lint, typecheck e testes do projeto. Depois confira o que o card pede, item
por item, extraindo critérios verificáveis da descrição.

## 5. Fechar

0. **Pare o timer** (`clicklocal_stop_timer`) antes de qualquer outra coisa deste passo.
1. **Sempre** deixe o card na coluna que corresponde ao resultado, se o board tiver
   uma. Nunca o deixe como "em andamento" ao terminar:
   - tudo verificado de fato: coluna de concluído (ex.: **Done**);
   - implementado, mas com verificação pendente que este ambiente não consegue
     fazer: coluna de validação (ex.: **Testing**), se existir. Não force concluído.
   - sem coluna equivalente: deixe onde está e deixe o estado claro no comentário.
2. **Sempre** comente no card (`clicklocal_add_comment`), inclusive quando a task
   para no meio por um bloqueio. O comentário cobre:
   - o que mudou e por quê (bug: sintoma, causa raiz, correção);
   - arquivos-chave tocados;
   - como foi validado;
   - decisões de escopo tomadas por conta própria;
   - pendências explícitas. Nunca finja que algo foi verificado sem ter sido;
   - o tempo gasto nesta rodada (some os trechos de `clicklocal_list_time_entries`).
3. Se surgir algo fora do escopo, mencione ao relatar ou crie um card novo
   (`clicklocal_create_card`) na coluna de backlog ou de bugs, se existir.
4. **Confira o resultado**: chame `clicklocal_get_card` e verifique que a coluna é a
   esperada e que o comentário aparece. Só então responda ao usuário.

### Checklist antes de responder

- [ ] O card foi para a coluna do resultado (quando o board tem uma) ou o estado ficou claro no comentário?
- [ ] Existe um comentário novo no card com mudanças, validação e pendências?
- [ ] Conferi com `clicklocal_get_card` depois de atualizar?
- [ ] O timer foi parado e o tempo registrado (`clicklocal_list_time_entries` mostra o trecho)?

Se algum item estiver sem marcar, faça-o agora, antes da resposta final.

## Card bloqueado

Bloqueios explícitos ficam em `dependencies.blockedBy` do card (`open: true` = ainda
bloqueia). Mover um card bloqueado é permitido, mas a resposta traz `warnings`:
repasse o aviso ao usuário. Ao descobrir uma dependência nova, registre-a com
`clicklocal_add_dependency`.

Se o card depende de algo ainda não pronto, pare e diga qual é o bloqueio antes de
implementar pela metade. Registre-o num comentário, **pare o timer** e deixe o card na
coluna em que faz sentido, não como "em andamento".
