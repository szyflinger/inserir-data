# Inserir data

Plugin do Obsidian para inserir datas enquanto você digita.

- `@` mostra **Hoje**, **Ontem**, **Amanhã** e **Outra data…** (abre o seletor de data do Obsidian, o mesmo das propriedades) e insere a data.
- `&` mostra as mesmas opções e acrescenta uma linha com `***` abaixo da data:

  ```
  27/12/2026
  ***
  ```

Também dá para digitar a data: `@25/12` ou `&3/1/2027`. Em inglês também funcionam `@today`, `@yesterday`, `@tomorrow` e `@other`. Os nomes podem ser trocados para inglês nos ajustes.

O gatilho é ignorado no meio de palavras (`nome@email.com`, `P&D`). O `&` também é ignorado em blocos de código e, dentro de tabelas, insere só a data.

## Botão na barra do celular

Adicione o comando **Inserir data: Log** à barra de ferramentas do editor.

- **Toque:** acrescenta a data de hoje e `***` no fim da seção `# Log`, com o cursor na linha acima da data. Se a nota não tiver a seção, ela é criada no fim.
- **Segurar:** menu com **Inserir data** (a lista do `@`, no cursor), **Inserir data \*\*\*** (a lista do `&`, no cursor, com uma linha vazia acima da data) e **Log (escolher)** (igual ao toque, mas com o seletor de data).

## Com o Natural Language Dates

Os dois convivem sem mudar nada: este plugin responde primeiro e consulta o Natural Language Dates para o que não conhece. Com ele ativo, expressões como `@next monday`, `@in 3 days` e `@time:now` continuam funcionando, e passam a valer também com `&`.

## Ajustes

Liga/desliga para `@` e `&`, formato da data, texto acrescentado pelo `&`, linha em branco antes dele, linha vazia acima da data, título da seção do Log e idioma das opções.

## Comandos

- Log
- Log (escolher)
- Inserir data (lista do @)
- Inserir data com *** (lista do &)
- Inserir data pelo calendário
- Inserir data com *** pelo calendário

## No QuickAdd e no Templater

O seletor também pode ser chamado de fora. Em uma Capture do QuickAdd, no lugar de `{{VDATE:...}}`:

````
```js quickadd
return (await this.app.plugins.plugins["inserir-data"].escolherData()) ?? this.abort();
```
````

Sem escolha, a captura é cancelada. Para outro formato: `escolherData({ format: "YYYY-MM-DD" })`.

## Instalação via BRAT

`szyflinger/inserir-data`

## Créditos

Baseado no comportamento do [Natural Language Dates](https://github.com/argenos/nldates-obsidian) (sugestões ao digitar `@`). Código próprio.
