# Monte o seu Bugre M150

Configurador 3D de um buggy Bugre: gire o carro e troque cores, rodas, largura dos pneus, rebaixamento, faróis, lanternas, instrumentos, interior, retrovisores, capota, entradas de ar na tampa do motor, ponteiras de escapamento e suporte de bicicleta. Um painel elétrico liga e desliga faróis, DRL, faroletes, pisca, farol de milha, luzes de trás e a iluminação dos instrumentos. Regula também o diâmetro do volante, a altura e a distância lateral das rodas por eixo; se o pneu passa da carroceria, o para-lama se alarga para cobri-lo, ou deixa o pneu para fora até o limite escolhido. A tampa do motor abre e fecha aos poucos e mostra o motor escolhido. A tampa dianteira abre do mesmo jeito, girando pela frente, e mostra o tanque. Para-choques, laterais e santantônio são de fibra e ficam fixos. Feito para ficar em `https://www.pt2vhf.com/bugre/`.

A carroceria foi modelada a partir de 11 fotos do carro real. As proporções vieram de uma reconstrução por pontos em comum entre as fotos, com a placa de 40 cm como escala. São medidas estimadas (entre-eixos de cerca de 2,26 m), não de trena.

## Rodar

É um site estático, sem etapa de compilação. Sirva a pasta e abra no navegador:

    python -m http.server 8000

O three.js 0.170.0 vem do jsDelivr e as fontes do Google Fonts, então é preciso internet.

## Testes

    npm install
    npm test

## Publicar

O site fica na pasta `bugre/` do repositório PT2VHF-Site. Antes de copiar, aumente o `v=` de todos os arquivos em `index.html`: a CDN da hospedagem guarda versões antigas por até 7 dias.

## Onde mexer

| Arquivo | O que tem |
| --- | --- |
| `js/catalog.js` | opções, cores, circuitos elétricos, configuração do carro das fotos e pontos de partida |
| `js/car/parts.js` | rodas, faróis, lanternas, para-choques (fixos), painel, retrovisores, capota e suporte de bicicleta |
| `js/car/body.js` | carroceria, para-brisa, santantônio e cabine |
| `js/viewer.js` | câmera, luz e miniaturas |
| `js/car/engine.js` | motores e tanque, que aparecem com as tampas abertas |
| `js/car/chassis.js` | plataforma, câmbio, eixos, suspensão (original ou Mekatron), freios e direção, que aparecem com a carroceria transparente |
| `js/car/ghost.js` | transparência da carroceria |
| `js/wind.js` | túnel de vento: transforma o carro montado em cubos e desenha a fumaça |
| `js/flow.js` | cálculo aproximado do ar em volta do carro, em segundo plano |
| `js/app.js` | interface |

O botão "Salvar por link" guarda o carro inteiro no próprio endereço (`toLink` e `fromLink`, em `js/catalog.js`), sem cadastro. O link curto (`pt2vhf.com/bugre/nome`) é um redirecionamento para esse endereço: `projeto.php` guarda cada nome em um arquivo fora da pasta pública e nunca sobrescreve um nome usado. `LINK_BASE` é congelada: links antigos dependem dela. Em um carro aberto por link, "Voltar ao original" volta ao carro do link.

Para criar uma opção, acrescente uma linha em `js/catalog.js`, outra em `LINK_BASE` com o valor que deixa o carro como era antes e, se for uma peça nova, a geometria em `js/car/parts.js`.

As fotos originais e a placa verdadeira não estão neste repositório, que é público.
