# RJMusic 🎵

RJMusic is a music discovery web application designed to help users discover new artists, albums, and songs.

The goal of the project is to create a more interactive way to explore music by focusing on recommendations and connections between artists rather than only displaying music information.

## Features

### Music Discovery

- Search for artists, albums, and songs
- Explore similar artists and albums
- Discover music through moods and categories
- Find recommendations based on music preferences

### Artist Pages

Artist pages include:

- Artist information
- Biography and background details
- Discography
- Popular tracks
- Related artists
- Recommended albums

### Album Pages

Album pages provide:

- Album artwork
- Tracklists
- Release information
- Artist details
- Similar albums
- Related recommendations

### Mood Discovery

Users can browse music based on different experiences and styles:

- Late Night
- Summer
- Workout
- Chill
- Emotional
- Party

Each category focuses on helping users find music that matches a specific feeling or situation.

### Music Previews

Available track previews can be played directly within the application.

### Personal Library

Users can save discoveries locally:

- Favorite artists
- Favorite albums
- Saved music

No account is required.

## Tech Stack

- HTML
- CSS
- JavaScript
- iTunes Search API
- Last.fm API
- MusicBrainz API
- Wikipedia/Wikidata API
- GitHub Pages

## Data Sources

RJMusic combines multiple APIs to improve the quality of music information.

### iTunes API

Used for:

- Album and track information
- Artwork
- Preview clips

### Last.fm API

Used for:

- Similar artists
- Tags
- Music relationships

### MusicBrainz API

Used for:

- Artist and release information
- Discography organization

### Wikipedia/Wikidata

Used for:

- Artist biographies
- Additional background information

## Project Structure

```
RJMusic/
│
├── index.html
├── search.html
├── artist.html
├── album.html
├── mood.html
│
├── css/
│
├── js/
│   ├── api/
│   ├── core/
│   ├── components/
│   ├── data/
│   └── page modules
│
└── README.md
```

## Development

RJMusic is a frontend-only application built to run without a backend.

To test locally:

```bash
python3 -m http.server 8080
```

Then open the application in your browser.

## Design Goals

The goal of RJMusic was to build a music discovery experience that feels closer to a modern streaming platform than a music database.

The project focuses on:

- Clean user experience
- Music exploration
- API integration
- Responsive design
- Recommendation-based discovery

## Future Improvements

Potential improvements:

- User accounts
- More advanced recommendation systems
- Spotify integration
- Personalized listening profiles
- Social sharing

## About

RJMusic was created as a personal software project exploring frontend development, external APIs, data organization, and building a complete user-focused application.
