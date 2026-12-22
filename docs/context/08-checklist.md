# Checklist do desafio

Lista derivada do e-mail e do brief para acompanhar o trabalho futuro. Todos os itens de implementação e entrega continuam pendentes. Esta fase apenas organizou o contexto.

## Preparação

- [ ] Confirmar o horário de recebimento e calcular o limite de 72 horas.
- [ ] Se o prazo não couber nos próximos dias, avaliar o aviso a Flavio antes de abrir o brief, conforme a condição do e-mail.
- [ ] Ler o brief com atenção, duas vezes.
- [ ] Criar a conta gratuita da Brevo com antecedência, por causa da verificação por telefone exigida antes da chave de API.
- [ ] Esclarecer com o recrutador a diferença de destinatários entre o e-mail e o PDF, ou registrar a decisão tomada.
- [ ] Registrar qualquer outra premissa razoável adotada diante de um ponto pouco claro.

## Descoberta e catálogo

- [ ] Descobrir o que os usuários podem fazer na Brevo.
- [ ] Projetar a descoberta de modo adequado a produtos desconhecidos.
- [ ] Incluir ações públicas disponíveis pela API documentada.
- [ ] Incluir ações privadas disponíveis para usuários autenticados, além dessa API.
- [ ] Considerar os exemplos citados: Create a contact, Add a contact to a list, Create an email campaign.
- [ ] Rotular cada ação como public, private ou both.
- [ ] Para cada ação, registrar o que um agente novo precisa enviar e o que recebe de volta.
- [ ] Conferir se o catálogo preserva as informações existentes na fonte oficial.
- [ ] Escolher para o catálogo o formato considerado mais adequado para um agente.

## Interface web

- [ ] Permitir que o revisor informe a URL de um produto.
- [ ] Identificar os métodos de autenticação disponíveis.
- [ ] Guiar o revisor na conexão da própria conta.
- [ ] Permitir iniciar a descoberta.
- [ ] Permitir acompanhar o progresso da descoberta.
- [ ] Permitir navegar pelas ações de negócio encontradas.
- [ ] Permitir solicitar ações públicas e privadas em linguagem natural pelo chat.
- [ ] Mostrar os resultados dessas solicitações.
- [ ] Se uma chave de API for necessária, explicar qual chave usar e onde inseri-la com segurança.
- [ ] Poder exercitar o pedido de exemplo: “Create a contact for Eduardo (eduardo@example.com) and add him to the Newsletter list.”

## Prova com agente novo

- [ ] Depois da descoberta, abrir um novo chat com um agente novo na aplicação.
- [ ] Fazer esse agente usar o catálogo para executar pelo menos uma ação privada de forma programática.
- [ ] Executar essa ação sem clicar pela interface da Brevo e sem automatizar a interface da Brevo.
- [ ] Mostrar como o resultado foi verificado.
- [ ] Mostrar uma captura para cada ação privada.
- [ ] Marcar quais ações privadas um agente novo repetiu.
- [ ] Verificar a reprodução pelo agente novo também para ações públicas, porque a cobertura dá mais crédito quando ele reproduz uma parcela maior do catálogo, incluindo ações públicas.
- [ ] Reunir a evidência de replay.

## Verificação antes do envio

- [ ] Comparar a saída produzida com as fontes.
- [ ] Revisar importações e etapas geradas mesmo quando elas terminarem sem erros.
- [ ] Confirmar que senhas, chaves de API e dados de sessão estão fora do repositório, do catálogo e dos exemplos.

## Pacote de entrega

- [ ] Link de um repositório que o time de revisão consiga acessar.
- [ ] Código.
- [ ] Instruções para iniciar a aplicação.
- [ ] Instruções para configurar o modelo.
- [ ] Instruções para testar o fluxo.
- [ ] Catálogo.
- [ ] Evidência de replay.
- [ ] Lacunas conhecidas e o que seria feito com mais tempo.
- [ ] Se o repositório for privado, conceder acesso a Flavio e Eduardo.
- [ ] Se o repositório for privado, preparar o repositório completo em ZIP.
- [ ] Explicação no corpo do e-mail, escrita por Tiago com as próprias palavras e sem assistência de IA, cobrindo processo, prioridades, uso de IA, ferramentas e modelos escolhidos, dificuldades e o que foi corrigido ou verificado pessoalmente.
- [ ] Enviar tudo em um único e-mail, depois de resolver a questão dos destinatários.
- [ ] Manter o take-home disponível para as entrevistas seguintes.

## Contexto já registrado

- [x] E-mail do recrutador transcrito.
- [x] Brief em PDF transcrito.
- [x] Requisitos, critérios, entregáveis, dicas, divergências e checklist organizados em Markdown.
- [x] Repositório Git local criado, sem implementação do sistema.
