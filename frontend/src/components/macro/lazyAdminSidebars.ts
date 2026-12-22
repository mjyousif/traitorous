import { lazy } from 'react';

// The host's panels load only when one opens: most players never see them.
export const AdminDirectEditSidebar = lazy(() =>
  import('./AdminDirectEditSidebar').then((m) => ({
    default: m.AdminDirectEditSidebar,
  })),
);
export const AdminParticipantsSidebar = lazy(() =>
  import('./AdminParticipantsSidebar').then((m) => ({
    default: m.AdminParticipantsSidebar,
  })),
);
export const AdminTurnClockSidebar = lazy(() =>
  import('./AdminTurnClockSidebar').then((m) => ({
    default: m.AdminTurnClockSidebar,
  })),
);
