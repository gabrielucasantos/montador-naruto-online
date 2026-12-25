const TERMS: Record<string, string> = {
  Fire: 'Fogo', Water: 'Água', Wind: 'Vento', Lightning: 'Raio', Earth: 'Terra',
  Damage: 'Dano', Tank: 'Tanque', Support: 'Suporte', Control: 'Controle',
  Mystery: 'Esotérica', Standard: 'Ataque comum', Chase: 'Perseguição', Passive: 'Passiva', 'Passive 1': 'Passiva 1', 'Passive 2': 'Passiva 2',
  Knockdown: 'Queda', 'Low Float': 'Flutuação', 'High Float': 'Voo', Repulse: 'Repelimento',
  Immobile: 'Imobilidade', Sleep: 'Sono', Interruption: 'Interrupção', Paralysis: 'Paralisia', Chaos: 'Caos',
  Blind: 'Cegueira', Ignition: 'Ignição', Poison: 'Veneno', Acupuncture: 'Acupuntura', Fear: 'Medo',
  Weakness: 'Fraqueza', Laceration: 'Laceração', Tag: 'Marca', Torture: 'Tortura', Dream: 'Sonho',
}
/** Termo em português; o que ainda não foi traduzido aparece como na fonte. */
export const t = (s: string) => TERMS[s] ?? s
export const MOVES = ['Knockdown', 'Low Float', 'High Float', 'Repulse']
