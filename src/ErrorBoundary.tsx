import React from 'react';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  state: State = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): State {
    let message = '畫面發生未預期的錯誤，請重新整理頁面。';
    try {
      const parsed = JSON.parse(error.message);
      if (parsed && typeof parsed.error === 'string') {
        message = `雲端資料操作失敗：${parsed.error}`;
      }
    } catch {
      if (error.message) {
        message = error.message;
      }
    }
    return { hasError: true, message };
  }

  componentDidCatch(error: Error): void {
    console.error('ErrorBoundary caught:', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <main>
          <header>
            <h1>🥬 冰箱剩餘食材拯救器</h1>
            <p>勾選快過期的食材，幫你配對能做的懶人料理，並告訴你還能放幾天。</p>
          </header>
          <section>
            <div className="warn" role="alert">
              ⚠️ {this.state.message}
            </div>
            <button type="button" onClick={() => window.location.reload()}>
              重新載入頁面
            </button>
          </section>
        </main>
      );
    }
    return this.props.children;
  }
}
