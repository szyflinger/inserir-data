# Inserir data

Plugin do Obsidian para inserir datas enquanto você digita.

- `@` mostra **Today**, **Yesterday**, **Tomorrow** e **Other date…** (abre o seletor de data do Obsidian, o mesmo das propriedades) e insere a data.
- `&` mostra as mesmas opções e acrescenta uma linha com `***` abaixo da data:

  ```
  27/12/2026
  ***
  ```

Também dá para digitar a data: `@25/12` ou `&3/1/2027`. Em português funcionam `@hoje`, `@ontem`, `@amanhã` e `@outra`.

O gatilho é ignorado no meio de palavras (`nome@email.com`, `P&D`). O `&` também é ignorado em blocos de código e, dentro de tabelas, insere só a data.

## Com o Natural Language Dates

Os dois convivem sem mudar nada: este plugin responde primeiro e consulta o Natural Language Dates para o que não conhece. Com ele ativo, expressões como `@next monday`, `@in 3 days` e `@time:now` continuam funcionando, e passam a valer também com `&`.

## Ajustes

Liga/desliga para `@` e `&`, formato da data, texto acrescentado pelo `&`, linha em branco antes dele e idioma das opções.

## Comandos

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
