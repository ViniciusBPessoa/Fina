import type { PlannedItem } from '@fina/contracts';
import { Money } from '@/components/ui/money';
import { TextAction } from '@/components/ui/text-action';
import { AMOUNT_MODE_LABEL, CERTAINTY_LABEL, FREQUENCY_LABEL, plural } from '@/lib/format';

/** O que se faz com o previsto inteiro, e não com uma vez dele. */
export interface ItemActions {
  onEdit: (item: PlannedItem) => void;
  onTogglePause: (item: PlannedItem) => void;
  onDelete: (item: PlannedItem) => void;
}

/** O cadastro de um previsto, em uma frase, e o que dá para fazer com ele. */
export function ItemPanel({
  item,
  canEdit,
  actions,
}: {
  item: PlannedItem;
  canEdit: boolean;
  actions: ItemActions;
}) {
  return (
    <div>
      <p className="text-muted-foreground text-sm">
        {FREQUENCY_LABEL[item.frequency]}
        {item.interval > 1 && ` (a cada ${item.interval})`},{' '}
        {item.amountMode === 'RANGE' ? (
          <>
            de <Money plain cents={item.minCents ?? 0} /> a{' '}
            <Money plain cents={item.maxCents ?? 0} />
          </>
        ) : (
          <>
            {AMOUNT_MODE_LABEL[item.amountMode].toLowerCase()}
            {item.amountCents !== null && item.amountCents > 0 && (
              <>
                {' '}
                de <Money plain cents={item.amountCents} />
              </>
            )}
          </>
        )}
        . {item.accountName}, {item.categoryName}. {CERTAINTY_LABEL[item.certainty]}
        {item.autoConfirm && ', confirma sozinho'}
        {item.realizedCount > 0 &&
          `, ${plural(item.realizedCount, 'já confirmada', 'já confirmadas')}`}
        .
      </p>
      {canEdit && (
        <div className="flex flex-wrap gap-x-6">
          <TextAction onClick={() => actions.onEdit(item)}>Editar</TextAction>
          <TextAction onClick={() => actions.onTogglePause(item)}>
            {item.active ? 'Pausar' : 'Retomar'}
          </TextAction>
          <TextAction tone="danger" onClick={() => actions.onDelete(item)}>
            Apagar
          </TextAction>
        </div>
      )}
    </div>
  );
}
