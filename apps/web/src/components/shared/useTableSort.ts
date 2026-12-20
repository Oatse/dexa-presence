import { useSearchParams } from 'react-router';

export function useTableSort(keys: string[]) {
  const [params, setParams] = useSearchParams();
  const key = params.get('urut');
  const order = params.get('arah') ?? 'asc';
  const sort =
    key !== null &&
    keys.includes(key) &&
    params.getAll('urut').length === 1 &&
    params.getAll('arah').length <= 1 &&
    (order === 'asc' || order === 'desc')
      ? ({ key, order } as const)
      : undefined;
  function onSort(key: string) {
    setParams((previous) => {
      const updated = new URLSearchParams(previous);
      updated.delete('halaman');
      if (sort?.key === key && sort.order === 'desc') {
        updated.delete('urut');
        updated.delete('arah');
      } else {
        updated.set('urut', key);
        updated.set('arah', sort?.key === key ? 'desc' : 'asc');
      }
      return updated;
    });
  }
  return { sort, onSort };
}
