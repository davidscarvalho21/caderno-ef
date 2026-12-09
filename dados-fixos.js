/* Dados fixos (sem dados de alunos): critérios por matéria e banco de questões */
const CRITERIOS_MOD = {
"Atletismo": ["Corrida de velocidade e partidas", "Resistência e gestão do ritmo", "Estafetas e transmissão", "Saltos", "Lançamentos", "Regras, funções de juiz e cooperação"],
"Futsal": [
"Receção e controlo orientado",
"Passe, condução e remate",
"Desmarcação e apoio ao portador",
"Marcação, cobertura e recuperação",
"Decisão conforme oposição/transição",
"Regras, arbitragem e cooperação"
],
"Basquetebol": [
"Receção, passe e drible",
"Lançamento parado e na passada",
"Desmarcação e ocupação do espaço",
"Marcação individual e ressalto",
"Decisão em ataque e defesa",
"Regras, arbitragem e cooperação"
],
"Andebol": [
"Receção, passe e drible",
"Remate em apoio/suspensão",
"Desmarcação e ocupação do espaço",
"Marcação e recuperação defensiva",
"Decisão em ataque e defesa",
"Regras, arbitragem e cooperação"
],
"Voleibol": [
"Posição base e deslocamentos",
"Serviço por baixo",
"Toque de dedos e manchete",
"Sustentação e organização em 3 toques",
"Ocupação do espaço e transição",
"Regras, arbitragem e cooperação"
],
"Badminton": [
"Pega e posição base",
"Deslocamentos e recuperação",
"Serviço e devolução",
"Continuidade da troca",
"Colocação, iniciativa e ofensividade",
"Regras, arbitragem e cooperação"
],
"Ginástica": [
"Rolamentos e controlo corporal",
"Equilíbrios, apoios e flexibilidade",
"Ligações, fluidez e alinhamento",
"Figuras, pegas e ajudas",
"Composição e análise da sequência",
"Segurança, cooperação e autonomia"
],
"Dança — Regadinho": [
"Pulsação e sentido rítmico",
"Passo base e coordenação",
"Postura, pega e deslocamentos",
"Orientação, pares e formações",
"Memorização da sequência",
"Expressividade, cooperação e respeito"
],
"Orientação": [
"Orientação correta do mapa",
"Legenda e simbologia",
"Relação mapa–terreno",
"Localização e sequência de postos",
"Itinerário, decisão e autonomia",
"Segurança, cooperação e ambiente"
]
};
const QUESTOES = [{"n": 1, "tema": "Jogos Desportivos Coletivos", "p": "No basquetebol, qual é o número máximo de passadas que um jogador pode dar com a bola segura na mão sem a driblar?", "o": ["1 passada", "2 passadas", "3 passadas", "Não há limite desde que não corra rápido"], "r": 1}, {"n": 2, "tema": "Jogos Desportivos Coletivos", "p": "No voleibol, qual é a ação técnica mais adequada para rececionar um serviço forte vindo da equipa adversária?", "o": ["Passe de dedos", "Manchete", "Remate", "Bloco"], "r": 1}, {"n": 3, "tema": "Jogos Desportivos Coletivos", "p": "No voleibol, em que sentido é realizada a rotação das posições dos jogadores quando a equipa ganha o direito de servir?", "o": ["No sentido dos ponteiros do relógio (horário)", "No sentido contrário aos ponteiros do relógio (anti-horário)", "Por ordem numérica das camisolas", "Não existe rotação obrigatória"], "r": 0}, {"n": 4, "tema": "Jogos Desportivos Coletivos", "p": "No andebol, quantos passos pode um jogador dar no máximo com a bola na mão sem driblar nem passar?", "o": ["2 passos", "3 passos", "4 passos", "5 passos"], "r": 1}, {"n": 5, "tema": "Jogos Desportivos Coletivos", "p": "No futsal, como deve ser executado a reposição da bola em jogo pela linha lateral?", "o": ["Com as duas mãos por cima da cabeça", "Com o pé, sobre ou atrás da linha lateral", "Com a cabeça", "Lançada pelo guarda-redes"], "r": 1}, {"n": 6, "tema": "Jogos Desportivos Coletivos", "p": "No basquetebol, o que acontece quando um jogador para o drible segurando a bola com as duas mãos e volta a driblar?", "o": ["Falta pessoal", "Violação de duplo drible", "Lançamento livre para o adversário", "É uma jogada válida"], "r": 1}, {"n": 7, "tema": "Atletismo", "p": "Nas provas de velocidade do atletismo (ex.: 100 metros), qual é a posição de partida regulamentar?", "o": ["Partida em pé", "Partida baixa com blocos de partida", "Partida sentada", "Partida em movimento"], "r": 1}, {"n": 8, "tema": "Atletismo", "p": "Nas corridas de estafetas, em que local da pista deve obrigatoriamente ser efetuada a transmissão do testemunho?", "o": ["Em qualquer ponto da pista", "Na zona de transmissão", "Apenas após a linha de meta", "Na pista exterior"], "r": 1}, {"n": 9, "tema": "Atletismo", "p": "No salto em comprimento, como deve ser efetuada a chamada (impulso)?", "o": ["Com os dois pés simultaneamente", "Apenas com um pé, antes ou sobre a tábua de chamada", "Com as mãos no solo", "Apoiando o joelho"], "r": 1}, {"n": 10, "tema": "Atletismo", "p": "Qual é o gesto técnico correto na fase final do arremesso do peso?", "o": ["Lançar com o braço totalmente estendido num balanço lateral", "Empurrar o peso a partir da região junto ao pescoço/queixo", "Lançar por baixo das pernas", "Atirar com as duas mãos por cima da cabeça"], "r": 1}, {"n": 11, "tema": "Ginástica", "p": "Na execução do rolamento à frente (rola à frente) na ginástica de solo, onde se deve apoiar a cabeça no início do movimento?", "o": ["O topo da cabeça bate diretamente no solo", "Queixo no peito, apoiando a zona da nuca/cervical no solo", "Apoia-se a testa no solo", "Apoia-se a face lateral do rosto"], "r": 1}, {"n": 12, "tema": "Ginástica", "p": "O que é fundamental para manter o equilíbrio no apoio de mãos (pino)?", "o": ["Olhar para os pés", "Alinhamento segmentar (punhos, ombros, bacia e pés) e contração abdominal", "Manter os cotovelos fletidos", "Dobrar continuamente os joelhos"], "r": 1}, {"n": 13, "tema": "Ginástica", "p": "No salto entre-mãos no plinto (ou cavalo), em que momento deve ocorrer a repulsão dos braços?", "o": ["Antes de tocar no trampolim", "No momento do contacto das mãos com o aparelho", "Durante a queda no colchão", "Não há contacto das mãos com o aparelho"], "r": 1}, {"n": 14, "tema": "Ginástica", "p": "Qual é a principal função da receção fletida no solo após a saída de um aparelho ginástico?", "o": ["Executar uma pirueta extra", "Amortecer o impacto fletindo os joelhos e garantindo a estabilidade", "Tocar com os joelhos no solo para parar o movimento", "Sair imediatamente a correr"], "r": 1}, {"n": 15, "tema": "Desportos de Raqueta", "p": "No badminton, em que condição o serviço é considerado válido quanto ao ponto de contacto com o volante?", "o": ["O batimento é feito acima da linha da cintura", "O batimento é feito abaixo da linha da cintura", "A qualquer altura, desde que a raquete suba", "Apenas em salto"], "r": 1}, {"n": 16, "tema": "Desportos de Raqueta", "p": "Que nome se dá à batida de fundo de campo no badminton que envia o volante em trajetória alta e funda para o fundo do campo adversário?", "o": ["Smash (Remate)", "Clear", "Drop (Amorteci)", "Drive"], "r": 1}, {"n": 17, "tema": "Desportos de Raqueta", "p": "Se o volante cair exatamente sobre a linha limite do campo durante uma jogada de badminton, a bola é considerada:", "o": ["Fora", "Dentro (ponto válido)", "Repetição da jogada", "Falta de quem bateu"], "r": 1}, {"n": 18, "tema": "Aptidão Física e Saúde", "p": "Qual é a capacidade motora definida pela capacidade do organismo resistir à fadiga em esforços de longa duração?", "o": ["Força explosiva", "Flexibilidade", "Resistência", "Velocidade de reação"], "r": 2}, {"n": 19, "tema": "Aptidão Física e Saúde", "p": "Quais são os locais anatómicos mais comuns e recomendados para a medição manual do pulso/frequência cardíaca?", "o": ["Artéria femoral (coxa) e cotovelo", "Artéria radial (pulso) e artéria carótida (pescoço)", "Tornozelo e peitoral", "Tíbia e abdómen"], "r": 1}, {"n": 20, "tema": "Aptidão Física e Saúde", "p": "Qual é o objetivo principal do aquecimento no início de uma aula de Educação Física?", "o": ["Provocar cansaço para diminuir o ritmo da aula", "Elevar a temperatura corporal e a frequência cardíaca, preparando músculos e articulações para o esforço", "Substituir a fase de meias ou alongamentos finais", "Testar a força máxima dos alunos"], "r": 1}, {"n": 21, "tema": "Aptidão Física e Saúde", "p": "A amplitude articular máxima que uma determinada articulação consegue realizar corresponde a que capacidade motora?", "o": ["Agilidade", "Flexibilidade", "Coordenação", "Equilíbrio"], "r": 1}, {"n": 22, "tema": "Aptidão Física e Saúde", "p": "Para prevenir problemas posturais na coluna vertebral durante o transporte da mochila escolar, deve-se:", "o": ["Transportar a mochila suspensa num só ombro", "Ajustar as alças para que a mochila fique junta às costas e apoiada nos dois ombros", "Usar a mochila o mais baixa possível perto da bacia", "Levar a mochila sempre segurada numa mão"], "r": 1}, {"n": 23, "tema": "Aptidão Física e Saúde", "p": "Qual é a recomendação correta para a hidratação durante a prática de atividade física em dias quentes?", "o": ["Beber grandes quantidades de água apenas no final da aula", "Beber pequenas quantidades de água com regularidade antes, durante e após o exercício", "Substituir a água por refrigerantes com gás", "Não beber líquidos para não prejudicar o rendimento"], "r": 1}, {"n": 24, "tema": "Expressão Corporal e Dança", "p": "Na dança e na expressão corporal, como se define o conceito de \"ritmo\"?", "o": ["A altura dos saltos executados", "A organização do movimento no tempo, em conformidade com uma cadência ou música", "A intensidade da força aplicada nos passos", "O número de bailarinos em palco"], "r": 1}, {"n": 25, "tema": "Expressão Corporal e Dança", "p": "Numa apresentação coreográfica em grupo, o termo \"sincronia\" significa:", "o": ["Cada elemento realizar movimentos aleatórios em tempos diferentes", "A execução simultânea e coordenada dos movimentos entre os elementos do grupo ao mesmo tempo e ritmo", "Executar movimentos sem qualquer suporte musical", "Realizar movimentos com mudanças de plano constantes"], "r": 1}];
/* Dias sem aulas no calendário escolar 2026/27 (feriados, interrupções letivas e conselhos de turma entre semestres).
   Usado só para gerar aulas novas quando o horário muda. Intervalos [início, fim] inclusivos. */
const SEM_AULAS = [
  ['2026-10-05', '2026-10-05'], ['2026-12-01', '2026-12-01'], ['2026-12-08', '2026-12-08'],
  ['2026-12-21', '2027-01-01'], ['2027-01-27', '2027-01-31'], ['2027-02-08', '2027-02-10'],
  ['2027-03-22', '2027-04-02'], ['2027-05-27', '2027-05-27'], ['2027-06-10', '2027-06-10'],
];
