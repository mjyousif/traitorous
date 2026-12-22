import type React from 'react';
import type { OrderButtons } from '../../utils/displayPrefs';
import { CoveredContext } from '../ui/coveredContext';
import { OrderButtonsContext } from './orderButtonsContext';

/** What `GameWorkspace` tells every layer of the order panel without passing it through each. */
export const OrderPanelProviders: React.FC<{
  orderButtons: OrderButtons;
  covered: boolean;
  children: React.ReactNode;
}> = ({ orderButtons, covered, children }) => (
  <CoveredContext.Provider value={covered}>
    <OrderButtonsContext.Provider value={orderButtons}>
      {children}
    </OrderButtonsContext.Provider>
  </CoveredContext.Provider>
);
