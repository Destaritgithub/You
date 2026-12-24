import { Component, type ErrorInfo, type ReactNode } from 'react'

interface Props {
  children: ReactNode
}
interface State {
  error: Error | null
}

/**
 * Catches render/runtime errors so the student sees a readable message and a
 * Reload button instead of a blank white screen.
 */
export default class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null }

  static getDerivedStateFromError(error: Error): State {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    // eslint-disable-next-line no-console
    console.error('ClassRoom error:', error, info)
  }

  render(): ReactNode {
    if (this.state.error) {
      return (
        <div className="screen">
          <div className="card">
            <div className="logo">⚠️</div>
            <h1>Something went wrong</h1>
            <p className="sub">Please reload the page and sign in again.</p>
            <p className="error" style={{ textAlign: 'left', wordBreak: 'break-word' }}>
              {this.state.error.message}
            </p>
            <button className="primary" onClick={() => location.reload()}>
              Reload
            </button>
          </div>
        </div>
      )
    }
    return this.props.children
  }
}
