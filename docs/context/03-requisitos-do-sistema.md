# Requisitos do sistema

Requisitos extraídos do brief e das dicas do e-mail. O texto de origem permanece em inglês para preservar a formulação. Este arquivo organiza os requisitos; ele não define uma solução nem inicia a implementação.

## Objetivo

| ID | Requisito | Fonte |
| --- | --- | --- |
| OBJ-01 | Construir um sistema que descubra o que os usuários podem fazer e transforme essas ações de negócio em um catálogo que um agente de IA possa usar. | Brief, seção 01 |
| OBJ-02 | Partir da observação de que muitos produtos permitem aos usuários fazer mais do que suas APIs públicas suportam. | Brief, seção 01 |
| OBJ-03 | Projetar para produtos desconhecidos. | Brief, seção 01: “Design for unfamiliar products.” |
| OBJ-04 | Usar a Brevo como produto deste desafio. Sistema-alvo: Brevo · brevo.com. | Brief, seção 01 e cabeçalho |
| OBJ-05 | Incluir ações públicas disponíveis pela API documentada. | Brief, seção 01 |
| OBJ-06 | Incluir ações privadas disponíveis para usuários autenticados, além dessa API. | Brief, seção 01 |
| OBJ-07 | Mostrar como o problema foi enquadrado, como a IA foi usada para resolvê-lo e como foi verificado o que ela construiu. | E-mail, descrição da intenção de Eduardo |

### Exemplos de ações citados no brief

- Create a contact
- Add a contact to a list
- Create an email campaign

O brief apresenta esses itens como exemplos. Ele não diz que o catálogo se limita a eles.

### Classificação das ações

Cada ação deve ser rotulada como uma destas categorias:

- `public`
- `private`
- `both`

Fonte: brief, seção 02, item 2.

## Interface web

O brief pede uma pequena interface web: “Build A Small Web Interface”. O e-mail reforça que há várias entregas, incluindo essa interface.

O design da interface fica a critério do candidato: “You choose the interface design and how the model uses the catalog.”

### 1. Conectar uma conta

| ID | Requisito | Fonte |
| --- | --- | --- |
| UI-01 | Permitir que os revisores informem a URL de um produto. | Brief, seção 02, item 1 |
| UI-02 | Identificar os métodos de autenticação disponíveis. | Brief, seção 02, item 1 |
| UI-03 | Guiar os revisores na conexão da própria conta deles. | Brief, seção 02, item 1 |

### 2. Explorar o catálogo

| ID | Requisito | Fonte |
| --- | --- | --- |
| UI-04 | Permitir que os revisores iniciem a descoberta. | Brief, seção 02, item 2 |
| UI-05 | Permitir que os revisores acompanhem o progresso da descoberta. | Brief, seção 02, item 2 |
| UI-06 | Permitir que os revisores naveguem pelas ações de negócio encontradas. | Brief, seção 02, item 2 |
| UI-07 | Rotular cada ação como pública, privada ou ambas. | Brief, seção 02, item 2 |

### 3. Executar ações pelo chat

| ID | Requisito | Fonte |
| --- | --- | --- |
| UI-08 | Permitir que os revisores solicitem ações públicas e privadas em linguagem natural. | Brief, seção 02, item 3 |
| UI-09 | Permitir que os revisores vejam os resultados. | Brief, seção 02, item 3 |
| UI-10 | A escolha de como o modelo usa o catálogo fica com o candidato. | Brief, seção 02, item 3 |
| UI-11 | Se for necessária uma chave de API, explicar qual chave usar e onde inseri-la com segurança. | Brief, seção 02, item 3 |

### Pedido de exemplo para experimentar

O brief destaca este pedido na caixa **TRY IT**:

> “Create a contact for Eduardo (eduardo@example.com) and add him to the Newsletter list.”

O pedido combina duas ações citadas como exemplos: criar um contato e adicionar um contato a uma lista. O nome usado é Eduardo, e o e-mail do contato é `eduardo@example.com`. A lista é `Newsletter`.

## Prova de funcionamento de ponta a ponta

| ID | Requisito | Fonte |
| --- | --- | --- |
| E2E-01 | Depois da descoberta, iniciar um novo chat com um agente novo dentro da aplicação. | Brief, seção 03 |
| E2E-02 | Fazer esse agente usar o catálogo para executar pelo menos uma ação privada. | Brief, seção 03 |
| E2E-03 | A execução deve ser programática. | Brief, seção 03 |
| E2E-04 | A execução deve ocorrer sem clicar pela interface da Brevo e sem automatizar a interface da Brevo. | Brief, seção 03: “without clicking through or automating the Brevo UI.” |
| E2E-05 | Mostrar como o resultado foi verificado. | Brief, seção 03 |

## Qualidade do catálogo para um agente novo

Estas orientações vêm das dicas do e-mail e dos critérios do brief.

| ID | Requisito | Fonte |
| --- | --- | --- |
| CAT-01 | Pensar no que um agente novo precisa para usar cada ação de ponta a ponta: o que ele envia e o que recebe de volta. | E-mail, dica 2 |
| CAT-02 | Preservar no catálogo as informações que existem na fonte oficial. Se o catálogo perder informação que a fonte oficial tem, o agente também a perde. | E-mail, dica 2 |
| CAT-03 | Entregar o catálogo no formato considerado mais adequado para um agente. | Brief, seção 05 |
| CAT-04 | Entregar evidência de replay junto com o catálogo. | Brief, seção 05 |
| CAT-05 | Ações públicas podem se apoiar na documentação oficial, sem captura ou replay. | Brief, seção 04, Reliability |
| CAT-06 | Mostrar uma captura para cada ação privada. | Brief, seção 04, Reliability |
| CAT-07 | Marcar quais ações privadas um agente novo repetiu. | Brief, seção 04, Reliability |
| CAT-08 | Mais crédito é concedido à medida que um agente novo reproduz com sucesso uma parcela maior do catálogo, incluindo ações públicas. | Brief, seção 04, Coverage |

## Verificação

| ID | Requisito | Fonte |
| --- | --- | --- |
| VER-01 | Conferir a própria saída com as fontes antes do envio. | E-mail, dica 3 |
| VER-02 | Não presumir que uma importação ou uma etapa gerada está correta apenas porque executou sem erros. | E-mail, dica 3 |
| VER-03 | Mostrar como o resultado da ação privada executada pelo agente novo foi verificado. | Brief, seção 03 |
| VER-04 | Explicar como a IA foi usada para projetar, construir e verificar o sistema. | Brief, seção 04, Use of AI |

## Segredos e conta

| ID | Requisito | Fonte |
| --- | --- | --- |
| SEC-01 | Usar a própria conta gratuita da Brevo. | Brief, seção 06 |
| SEC-02 | Manter senhas, chaves de API e dados de sessão fora do repositório, do catálogo e dos exemplos. | Brief, seção 06; e-mail, nota prática 3 |
| SEC-03 | Criar a conta gratuita da Brevo logo no início. A Brevo pede verificação por telefone antes de fornecer uma chave de API, e isso pode demorar. | E-mail, nota prática 1 |

## Fora do escopo desta fase

Estes requisitos descrevem o sistema que será construído depois. Nesta fase, o repositório apenas registra o contexto.
