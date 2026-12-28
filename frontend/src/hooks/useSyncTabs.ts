import { useEffect } from 'react';

import { subscribeToTree } from '@/store/useDataStore';
import { getTreeUIState } from '@/store/useTreeUIStore';

// Closes tabs for notes that leave the tree: trashed, archived, deleted with
// their folder, or dropped on logout.
const useSyncTabs = () => {
  useEffect(
    () => subscribeToTree((tree) => getTreeUIState().actions.syncTabs(tree)),
    [],
  );
};

export default useSyncTabs;
