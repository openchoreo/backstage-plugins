import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { EndpointReleaseDetailsWrapper } from './EndpointReleaseDetailsWrapper';

// The page has its own tests; this checks what the route hands it.
jest.mock('./EndpointReleaseDetailsPage', () => ({
  EndpointReleaseDetailsPage: ({ envName, onBack }: any) => (
    <div>
      <span data-testid="env">{envName}</span>
      <button type="button" onClick={onBack}>
        back
      </button>
    </div>
  ),
}));

const LocationProbe = () => (
  <div data-testid="location">{useLocation().pathname}</div>
);

const renderAt = (path: string) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route
          path="/environments/release/:envName"
          element={<EndpointReleaseDetailsWrapper />}
        />
        <Route path="/environments" element={<LocationProbe />} />
      </Routes>
    </MemoryRouter>,
  );

describe('EndpointReleaseDetailsWrapper', () => {
  it('opens the page for the environment in the route', () => {
    renderAt('/environments/release/development');

    expect(screen.getByTestId('env')).toHaveTextContent('development');
  });

  it('goes back to the deploy view', () => {
    renderAt('/environments/release/development');

    fireEvent.click(screen.getByText('back'));

    expect(screen.getByTestId('location')).toHaveTextContent('/environments');
  });
});
