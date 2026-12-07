# Encomendas do condomínio

App para a portaria registrar a **entrada** e a **saída** de encomendas, com foto da etiqueta, leitura automática dos dados e assinatura de quem retira. Funciona no celular (instala como app) e guarda tudo no Google Drive e no Google Planilhas do próprio condomínio.

Não há dado pessoal neste repositório. O PIN fica só no servidor.

## Como usar
1. Abra o endereço do app e digite o PIN (só na primeira vez em cada aparelho).
2. Escolha quem está recebendo.
3. Use **Entrada** quando chegar uma encomenda e **Saída** quando o morador retirar.

## Como replicar para outro condomínio
1. **Copie o projeto** para a conta Google do novo condomínio (pasta `apps-script/`: cole os arquivos no Apps Script ou use `clasp push`).
2. **Publique o Apps Script** como aplicativo da web: executar como "eu" e acesso para "qualquer pessoa". Anote o endereço gerado.
3. **Troque a URL** na única linha do arquivo `config.js` pelo endereço do passo 2.
4. **Defina o PIN** em Configurações do projeto → Propriedades do script → nova propriedade chamada `PIN`. Use 8 caracteres ou mais, misturando letras e números (o sistema recusa PIN mais curto). Digite o valor você mesmo; ele nunca deve ir para o código nem para o chat.
   Cada aparelho digita o PIN uma vez e passa a usar uma chave própria. Trocar o PIN faz todos os aparelhos pedirem o PIN de novo.
5. **Preencha a aba Config** da planilha (criada sozinha no primeiro uso) ou, mais fácil, a tela **Configurações** dentro do app: CEP do condomínio, nomes de quem recebe e e-mail de backup.
6. **Ative o backup por e-mail** rodando a função `instalarGatilhos` uma vez no editor do Apps Script e autorizando o acesso pedido.
7. Publique o front (GitHub Pages ou outra hospedagem de páginas) e abra o endereço no celular.

## Para quem mexe no código
- `apps-script/Parse.js` tem as funções puras (leitura da etiqueta, nomes de arquivo, log, backup). Teste: `node tests/parse.test.js`.
- `config.js` é o único lugar com o endereço do sistema.
