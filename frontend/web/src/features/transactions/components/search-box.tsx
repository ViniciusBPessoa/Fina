'use client';

/**
 * A busca por texto da tabela (UC-055).
 *
 * Separada dos outros filtros porque é a única que dispara a cada TECLA. Sem
 * espera, digitar "mercado" são sete requisições ao servidor e sete entradas
 * na URL; com os 350 ms abaixo, é uma. Os demais filtros são seletores e
 * mudam de uma vez, então escrevem na URL na hora.
 *
 * O estado local existe só enquanto a pessoa digita: quando o valor chega de
 * fora (limpar filtros, voltar no histórico do browser), o campo volta a
 * seguir a URL.
 */

import { useEffect, useRef, useState } from 'react';
import { Search } from 'lucide-react';
import { Input } from '@/components/ui/input';

const ESPERA_MS = 350;

export function SearchBox({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string | null) => void;
}) {
  const [texto, setTexto] = useState(value);
  const daUrl = useRef(value);

  // Valor trocado por fora: o campo acompanha
  if (value !== daUrl.current) {
    daUrl.current = value;
    if (value !== texto) setTexto(value);
  }

  useEffect(() => {
    if (texto === daUrl.current) return;

    const id = setTimeout(() => {
      daUrl.current = texto;
      onChange(texto || null);
    }, ESPERA_MS);

    return () => clearTimeout(id);
  }, [texto, onChange]);

  return (
    <Input
      label="Buscar"
      icon={Search}
      value={texto}
      onChange={(event) => setTexto(event.target.value)}
      placeholder="Descrição ou observação"
      className="w-full"
    />
  );
}
