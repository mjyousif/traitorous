import { SidebarResizeHandle } from './ui/SidebarResizeHandle';

export interface WorkspaceResizeHandlesProps {
  isCompact: boolean;
  leftSidebarCollapsed: boolean;
  rightSidebarCollapsed: boolean;
  leftSidebarWidth: number;
  rightSidebarWidth: number;
  railWidth: number;
  getWorkspaceWidth: () => number;
  setLeftSidebarWidth?: (width: number) => void;
  setRightSidebarWidth?: (width: number) => void;
  onResizeStateChange: (resizing: boolean) => void;
}

export function WorkspaceResizeHandles({
  isCompact,
  leftSidebarCollapsed,
  rightSidebarCollapsed,
  leftSidebarWidth,
  rightSidebarWidth,
  railWidth,
  getWorkspaceWidth,
  setLeftSidebarWidth,
  setRightSidebarWidth,
  onResizeStateChange,
}: WorkspaceResizeHandlesProps) {
  if (isCompact) return null;
  return (
    <>
      {!leftSidebarCollapsed && setLeftSidebarWidth && (
        <SidebarResizeHandle
          side="left"
          width={leftSidebarWidth}
          otherOccupiedWidth={
            rightSidebarCollapsed ? railWidth : rightSidebarWidth
          }
          getWorkspaceWidth={getWorkspaceWidth}
          onWidthChange={setLeftSidebarWidth}
          onResizeStateChange={onResizeStateChange}
        />
      )}
      {!rightSidebarCollapsed && setRightSidebarWidth && (
        <SidebarResizeHandle
          side="right"
          width={rightSidebarWidth}
          otherOccupiedWidth={
            leftSidebarCollapsed ? railWidth : leftSidebarWidth
          }
          getWorkspaceWidth={getWorkspaceWidth}
          onWidthChange={setRightSidebarWidth}
          onResizeStateChange={onResizeStateChange}
        />
      )}
    </>
  );
}
