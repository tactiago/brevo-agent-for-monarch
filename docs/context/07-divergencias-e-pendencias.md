# Divergências, pontos em aberto e premissas

Os itens abaixo registram o que as fontes deixam diferente ou sem informação, para consulta antes de decidir.

## Divergência sobre os destinatários da entrega

| Fonte | Instrução |
| --- | --- |
| E-mail de Flavio Hernandez | “Send everything in one email to me and to Eduardo at (eduardo.godoy@testbox.com).” |
| PDF, página 3 | “reply by email to the LatamCent recruiter who contacted you with your repository link and supporting materials.” Em seguida: “Send your submission only to that recruiter.” E: “Your recruiter shares it with the review team and keeps you updated on next steps.” |

O e-mail pede o envio a Flavio e a Eduardo. O PDF pede o envio somente ao recrutador e diz que esse recrutador compartilha a entrega com o time de revisão.

Estado: **resolvido por Tiago em 21/12/2026**. A entrega será enviada a Flavio e a Eduardo, como pede o e-mail.

O e-mail também diz que, se o repositório for privado, o acesso deve ser dado “to both of us”. Isso indica duas pessoas com necessidade de acesso, no contexto do e-mail enviado por Flavio e que menciona Eduardo.

## Prazo sem horário inicial conhecido

As fontes concordam em 72 horas.

- O e-mail conta a partir do momento em que o e-mail é recebido.
- O PDF conta a partir do recebimento do brief: “Within 72 hours of receiving this brief”.

O texto do e-mail não informa data nem hora de recebimento. Os metadados do PDF registram criação em 2026-12-14 18:08:48 +0000, que corresponde à geração do arquivo e não comprova o recebimento.

Estado: Tiago informou que o e-mail chegou em 21/12/2026. O prazo termina em 24/12/2026, no mesmo horário do recebimento. O horário exato ainda não foi informado.

O e-mail oferece a possibilidade de combinar outro período, desde que Flavio seja avisado antes da abertura do brief.

## Informações ausentes no material recebido

| Item | Situação |
| --- | --- |
| Assunto do e-mail | Não informado |
| Endereço de e-mail de Flavio Hernandez | Não informado no texto |
| Data e hora de recebimento | 21/12/2026, segundo Tiago; hora não informada |
| Formato obrigatório do catálogo | Não definido. O brief pede o formato que o candidato considerar melhor para um agente. |
| Modelo ou provedor de IA obrigatório | Não definido. A entrega deve informar quais ferramentas e modelos foram escolhidos. |
| Tecnologia da interface web | Não definida. O design fica a critério do candidato. |
| Lista fechada de ações da Brevo | Não fornecida. Há três exemplos: Create a contact, Add a contact to a list, Create an email campaign. |
| Definição operacional detalhada de ação pública, privada e “both” | O brief distingue ações públicas disponíveis pela API documentada e ações privadas disponíveis para usuários autenticados além dessa API, e pede o rótulo public, private ou both. |
| Visibilidade exigida do repositório | Não exige repositório público. Exige que o time de revisão tenha acesso. Se for privado, o e-mail pede acesso para os dois e um ZIP completo. |

## Pontos que o brief deixa à escolha do candidato

- O design da interface.
- Como o modelo usa o catálogo.
- O formato do catálogo mais adequado para um agente.
- Como enquadrar o problema, já que o desafio é aberto de propósito.

Se uma escolha depender de algo pouco claro, a orientação das fontes é perguntar ao recrutador ou registrar uma premissa razoável.

## Estado do repositório remoto

Nesta fase foi criado apenas o repositório Git local `brevo-agent-for-monarch`, na branch `main`, sem commits e sem remote.

A entrega futura exige um link de repositório acessível ao time de revisão. A publicação e o compartilhamento desse acesso ainda não foram feitos.

## Premissas adotadas

As premissas e decisões do sistema estão em [2026-12-21-brevo-agent-design.md](../superpowers/specs/2026-12-21-brevo-agent-design.md).
