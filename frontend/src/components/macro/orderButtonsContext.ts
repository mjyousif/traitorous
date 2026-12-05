import { createContext, useContext } from 'react';
import type { OrderButtons } from '../../utils/displayPrefs';

/**
 * The player's Display Settings choice for the compact order buttons: icons, or the letters
 * H, M, S, C (R and D in retreats). `GameWorkspace` provides it so it reaches every unit card
 * without passing through each layer of the order panel; anything outside it gets icons.
 */
export const OrderButtonsContext = createContext<OrderButtons>('symbols');

export const useOrderButtons = (): OrderButtons =>
  useContext(OrderButtonsContext);
