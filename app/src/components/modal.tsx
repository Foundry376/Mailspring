import _ from 'underscore';
import React, { CSSProperties } from 'react';
import ReactDOM from 'react-dom';
import * as Actions from '../flux/actions';
import { RetinaImg } from './retina-img';

type ModalProps = {
  className?: string;
  height?: number;
  width?: number;
};

type ModalState = {
  animateClass: boolean;
  offset: number;
};

class Modal extends React.Component<ModalProps, ModalState> {
  _mounted = false;
  _modalRef = React.createRef<HTMLDivElement>();
  // Read while rendering: by componentDidMount, an autoFocus child inside the modal already has focus.
  _previousFocus: Element | null = document.activeElement;

  state = {
    offset: 0,
    animateClass: false,
  };

  componentDidMount() {
    this._mounted = true;
    this._focusImportantElement();
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        if (!this._mounted) return;
        this.setState({ animateClass: true });
      });
    });
  }

  // Focus goes back to where it was, unless something outside the modal has taken it since.
  componentWillUnmount() {
    this._mounted = false;
    const containerNode = ReactDOM.findDOMNode(this) as HTMLElement;
    const active = document.activeElement;
    const previous = this._previousFocus;
    const focusIsOurs = !active || active === document.body || containerNode.contains(active);
    if (focusIsOurs && previous instanceof HTMLElement && previous.isConnected) {
      previous.focus({ preventScroll: true });
    }
  }

  // A modal always takes focus, so the keyboard shortcuts of whatever it covers stop acting and
  // Escape reaches _onKeyDown. With no input or tabIndex element, the dialog itself is focused.
  _focusImportantElement = () => {
    const modalNode = this._modalRef.current;

    const focusable = modalNode.querySelectorAll('[tabIndex], input');
    const matches = _.sortBy(focusable, (node) => {
      if ((node as HTMLElement).tabIndex > 0) {
        return (node as HTMLElement).tabIndex;
      } else if (node.nodeName === 'INPUT') {
        return 1000000;
      }
      return 1000001;
    });
    if (matches[0]) {
      (matches[0] as HTMLElement).focus();
    } else {
      modalNode.focus({ preventScroll: true });
    }
  };

  _computeModalStyles = (height, width) => {
    const modalStyle: CSSProperties = {
      height: height,
      maxHeight: '95%',
      width: width,
      maxWidth: '95%',
      overflow: 'auto',
      position: 'absolute',
      backgroundColor: 'white',
      boxShadow: '0 10px 20px rgba(0,0,0,0.19), inset 0 0 1px rgba(0,0,0,0.5)',
      borderRadius: '5px',
    };
    return { modalStyle };
  };

  _onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      Actions.closeModal();
    }
  };

  render() {
    const { children, height, width } = this.props;
    const { modalStyle } = this._computeModalStyles(height, width);

    return (
      <div
        className={`modal-container ${this.state.animateClass && 'animate'}`}
        onKeyDown={this._onKeyDown}
        onClick={() => Actions.closeModal()}
      >
        <div
          ref={this._modalRef}
          className="modal"
          tabIndex={-1}
          style={modalStyle}
          onClick={(event) => event.stopPropagation()}
        >
          <RetinaImg
            className="modal-close"
            style={{ width: '14', WebkitFilter: 'none', zIndex: 1, position: 'relative' }}
            name="modal-close.png"
            mode={RetinaImg.Mode.ContentDark}
            onClick={(event) => {
              event.stopPropagation();
              Actions.closeModal();
            }}
          />
          {children}
        </div>
      </div>
    );
  }
}

export default Modal;
