import './style.css'
import * as THREE from 'three'

// Game state
let score = { player: 0, opponent: 0 }
let boost = 100 // Unified boost system
let lastBoostReset = 0 // Time of last boost reset

// Multiplayer state
let socket: WebSocket | null = null
let selfId = ''
let isHost = true
let myTeam = 'team1'

// @ts-ignore
let mySlotIndex = 0
// const remotePlayers: { [id: string]: { car: THREE.Group, team: string, slotIndex: number } } = {}
const roomPlayers: Array<{ id: string, name: string, team: string, slotIndex: number }> = []
let lastHostStateSentAt = 0
let lastPlayerStateSentAt = 0
// Game configuration - will be set from lobby
let ROOM_ID: string = new URLSearchParams(window.location.search).get('room') ?? 'default'
let PLAYER_NAME: string = new URLSearchParams(window.location.search).get('name') ?? ''
let PREFERRED_TEAM: string = 'team1'
// const CLIENT_UUID = `client-${Date.now()}-${Math.random().toString(36).substring(2, 9)}` // Unique identifier per tab

// Lobby system
let gameStarted = false

// Goal celebration state
let goalCelebration = {
  isActive: false,
  startTime: 0,
  duration: 4000, // 4 seconds total celebration
  cameraStartPosition: new THREE.Vector3(),
  cameraStartLookAt: new THREE.Vector3(),
  goalPosition: new THREE.Vector3(),
  countdownStart: 2000, // Start countdown after 2 seconds
  countdownDuration: 2000 // 2 seconds countdown
}

// Car state
let carPosition = new THREE.Vector3(0, 0, -5)
let carRotation = new THREE.Euler(0, 0, 0)
let carVelocity = new THREE.Vector3(0, 0, 0)
let carAngularVelocity = 0
let carOnGround = true
let canJump = true

// Ball state
let ballPosition = new THREE.Vector3(0, 1.25, 5) // Ball sits on ground (radius = 1.25)
let ballVelocity = new THREE.Vector3(0, 0, 0)
let ballSpin = new THREE.Vector3(0, 0, 0) // Ball rotation in radians per second
let ballTrail: THREE.Vector3[] = []
let particleSystem: THREE.Points | null = null

// Boost fire effects
let boostFireSystem: THREE.Points | null = null
let boostFireParticles: THREE.Vector3[] = []

// Celebration effects
let celebrationParticles: THREE.Points | null = null
let celebrationParticlePositions: THREE.Vector3[] = []
let celebrationParticleVelocities: THREE.Vector3[] = []

// Scene setup
const scene = new THREE.Scene()
const camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.1, 1000)
const renderer = new THREE.WebGLRenderer({ antialias: true })

// Set up renderer
renderer.setSize(window.innerWidth, window.innerHeight)
renderer.setClearColor(0x0a0a1a) // Dark night sky
renderer.shadowMap.enabled = true
renderer.shadowMap.type = THREE.PCFSoftShadowMap

// Add renderer to DOM
const app = document.querySelector<HTMLDivElement>('#app')!
app.appendChild(renderer.domElement)

// Create football field
function createField() {
  // Ground - grass-like texture
  const groundGeometry = new THREE.PlaneGeometry(40, 60)
  const groundMaterial = new THREE.MeshStandardMaterial({
    color: 0x2d5016, // Rich green
    roughness: 0.8,
    metalness: 0.0
  })
  const ground = new THREE.Mesh(groundGeometry, groundMaterial)
  ground.rotation.x = -Math.PI / 2
  ground.receiveShadow = true
  scene.add(ground)

  // Field boundaries - exposed brick walls
  const wallHeight = 4
  const wallThickness = 1

  // Exposed brick wall material
  const brickMaterial = new THREE.MeshStandardMaterial({
    color: 0xB85450, // Reddish brick color
    roughness: 0.9,
    metalness: 0.0,
    bumpScale: 0.3
  })

  // Side walls - full length
  const sideWallGeometry = new THREE.BoxGeometry(wallThickness, wallHeight, 60)
  
  // Left wall
  const leftWall = new THREE.Mesh(sideWallGeometry, brickMaterial)
  leftWall.position.set(-20, wallHeight/2, 0)
  leftWall.castShadow = true
  leftWall.receiveShadow = true
  scene.add(leftWall)

  // Right wall
  const rightWall = new THREE.Mesh(sideWallGeometry, brickMaterial)
  rightWall.position.set(20, wallHeight/2, 0)
  rightWall.castShadow = true
  rightWall.receiveShadow = true
  scene.add(rightWall)

  // Create impressive back walls behind goals
  createGoalBackWalls(brickMaterial)

  // Create detailed goals
  createDetailedGoals()

  // Add some field markings (simple white lines)
  const lineMaterial = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.9,
    metalness: 0.0
  })

  // Center circle
  const centerCircleGeometry = new THREE.RingGeometry(3, 3.2, 16)
  const centerCircle = new THREE.Mesh(centerCircleGeometry, lineMaterial)
  centerCircle.rotation.x = -Math.PI / 2
  centerCircle.position.y = 0.01 // Slightly above ground
  scene.add(centerCircle)

  // Center line - runs across the field width (X axis)
  const centerLineGeometry = new THREE.PlaneGeometry(40, 0.2)
  const centerLine = new THREE.Mesh(centerLineGeometry, lineMaterial)
  centerLine.rotation.x = -Math.PI / 2
  centerLine.position.y = 0.01
  scene.add(centerLine)

  // Add stadium environment
  addStadiumEnvironment()
}

function createGoalBackWalls(brickMaterial: THREE.Material) {
  const wallHeight = 8
  
  // Push walls much further back to give goals proper space
  const wallDistance = 20 // Much further back
  
  // Curved back wall behind each goal
  const wallRadius = 15
  const wallSegments = 16
  const wallGeometry = new THREE.CylinderGeometry(wallRadius, wallRadius, wallHeight, wallSegments, 1, false, Math.PI * 0.7, Math.PI * 0.6)
  
  // Back wall behind player goal - pushed way back
  const backWall1 = new THREE.Mesh(wallGeometry, brickMaterial)
  backWall1.position.set(0, wallHeight/2, -30 - wallDistance)
  backWall1.rotation.y = Math.PI
  backWall1.castShadow = true
  backWall1.receiveShadow = true
  scene.add(backWall1)
  
  // Back wall behind opponent goal - pushed way back
  const backWall2 = new THREE.Mesh(wallGeometry, brickMaterial)
  backWall2.position.set(0, wallHeight/2, 30 + wallDistance)
  backWall2.castShadow = true
  backWall2.receiveShadow = true
  scene.add(backWall2)
  
  // Add decorative pillars at the corners - also pushed back
  const pillarGeometry = new THREE.BoxGeometry(2, 12, 2)
  const pillarMaterial = new THREE.MeshStandardMaterial({
    color: 0x8B4513, // Dark brown
    roughness: 0.8,
    metalness: 0.1
  })
  
  // Pillars behind player goal - much further back
  const pillar1 = new THREE.Mesh(pillarGeometry, pillarMaterial)
  pillar1.position.set(-12, 6, -30 - wallDistance - 7)
  pillar1.castShadow = true
  scene.add(pillar1)
  
  const pillar2 = new THREE.Mesh(pillarGeometry, pillarMaterial)
  pillar2.position.set(12, 6, -30 - wallDistance - 7)
  pillar2.castShadow = true
  scene.add(pillar2)
  
  // Pillars behind opponent goal - much further back
  const pillar3 = new THREE.Mesh(pillarGeometry, pillarMaterial)
  pillar3.position.set(-12, 6, 30 + wallDistance + 7)
  pillar3.castShadow = true
  scene.add(pillar3)
  
  const pillar4 = new THREE.Mesh(pillarGeometry, pillarMaterial)
  pillar4.position.set(12, 6, 30 + wallDistance + 7)
  pillar4.castShadow = true
  scene.add(pillar4)
}

function createDetailedGoals() {
  // Goal post material - white painted metal
  const goalPostMaterial = new THREE.MeshStandardMaterial({
    color: 0xFFFFFF,
    roughness: 0.3,
    metalness: 0.8
  })

  // Net material - semi-transparent rope texture
  const netMaterial = new THREE.MeshStandardMaterial({
    color: 0xF5F5F5,
    transparent: true,
    opacity: 0.7,
    roughness: 0.9,
    metalness: 0.0
  })

  // Create both goals
  createSingleGoal(-30, goalPostMaterial, netMaterial) // Player goal
  createSingleGoal(30, goalPostMaterial, netMaterial)  // Opponent goal
}

function createSingleGoal(zPosition: number, postMaterial: THREE.Material, netMaterial: THREE.Material) {
  // Goal dimensions
  const goalWidth = 8
  const goalHeight = 6
  const goalDepth = 3
  const postRadius = 0.1
  
  // Create goal posts (vertical and horizontal bars)
  const postGeometry = new THREE.CylinderGeometry(postRadius, postRadius, goalHeight, 8)
  const crossbarGeometry = new THREE.CylinderGeometry(postRadius, postRadius, goalWidth, 8)
  const depthBarGeometry = new THREE.CylinderGeometry(postRadius, postRadius, goalDepth, 8)
  
  // Left post
  const leftPost = new THREE.Mesh(postGeometry, postMaterial)
  leftPost.position.set(-goalWidth/2, goalHeight/2, zPosition)
  leftPost.castShadow = true
  scene.add(leftPost)
  
  // Right post
  const rightPost = new THREE.Mesh(postGeometry, postMaterial)
  rightPost.position.set(goalWidth/2, goalHeight/2, zPosition)
  rightPost.castShadow = true
  scene.add(rightPost)
  
  // Top crossbar
  const crossbar = new THREE.Mesh(crossbarGeometry, postMaterial)
  crossbar.rotation.z = Math.PI / 2
  crossbar.position.set(0, goalHeight, zPosition)
  crossbar.castShadow = true
  scene.add(crossbar)
  
  // Back crossbar (top)
  const backCrossbar = new THREE.Mesh(depthBarGeometry, postMaterial)
  backCrossbar.rotation.x = Math.PI / 2
  backCrossbar.position.set(0, goalHeight, zPosition + (zPosition > 0 ? goalDepth/2 : -goalDepth/2))
  backCrossbar.castShadow = true
  scene.add(backCrossbar)
  
  // Left depth bar
  const leftDepthBar = new THREE.Mesh(depthBarGeometry, postMaterial)
  leftDepthBar.rotation.x = Math.PI / 2
  leftDepthBar.position.set(-goalWidth/2, goalHeight, zPosition + (zPosition > 0 ? goalDepth/2 : -goalDepth/2))
  leftDepthBar.castShadow = true
  scene.add(leftDepthBar)
  
  // Right depth bar
  const rightDepthBar = new THREE.Mesh(depthBarGeometry, postMaterial)
  rightDepthBar.rotation.x = Math.PI / 2
  rightDepthBar.position.set(goalWidth/2, goalHeight, zPosition + (zPosition > 0 ? goalDepth/2 : -goalDepth/2))
  rightDepthBar.castShadow = true
  scene.add(rightDepthBar)
  
  // Back left post
  const backLeftPost = new THREE.Mesh(postGeometry, postMaterial)
  backLeftPost.position.set(-goalWidth/2, goalHeight/2, zPosition + (zPosition > 0 ? goalDepth : -goalDepth))
  backLeftPost.castShadow = true
  scene.add(backLeftPost)
  
  // Back right post
  const backRightPost = new THREE.Mesh(postGeometry, postMaterial)
  backRightPost.position.set(goalWidth/2, goalHeight/2, zPosition + (zPosition > 0 ? goalDepth : -goalDepth))
  backRightPost.castShadow = true
  scene.add(backRightPost)
  
  // Create goal net (simplified as planes with holes)
  // Back net
  const backNetGeometry = new THREE.PlaneGeometry(goalWidth, goalHeight)
  const backNet = new THREE.Mesh(backNetGeometry, netMaterial)
  backNet.position.set(0, goalHeight/2, zPosition + (zPosition > 0 ? goalDepth : -goalDepth))
  if (zPosition > 0) backNet.rotation.y = Math.PI
  scene.add(backNet)
  
  // Left side net
  const sideNetGeometry = new THREE.PlaneGeometry(goalDepth, goalHeight)
  const leftSideNet = new THREE.Mesh(sideNetGeometry, netMaterial)
  leftSideNet.position.set(-goalWidth/2, goalHeight/2, zPosition + (zPosition > 0 ? goalDepth/2 : -goalDepth/2))
  leftSideNet.rotation.y = zPosition > 0 ? -Math.PI/2 : Math.PI/2
  scene.add(leftSideNet)
  
  // Right side net
  const rightSideNet = new THREE.Mesh(sideNetGeometry, netMaterial)
  rightSideNet.position.set(goalWidth/2, goalHeight/2, zPosition + (zPosition > 0 ? goalDepth/2 : -goalDepth/2))
  rightSideNet.rotation.y = zPosition > 0 ? Math.PI/2 : -Math.PI/2
  scene.add(rightSideNet)
  
  // Top net
  const topNetGeometry = new THREE.PlaneGeometry(goalWidth, goalDepth)
  const topNet = new THREE.Mesh(topNetGeometry, netMaterial)
  topNet.position.set(0, goalHeight, zPosition + (zPosition > 0 ? goalDepth/2 : -goalDepth/2))
  topNet.rotation.x = -Math.PI/2
  scene.add(topNet)
}

function addStadiumEnvironment() {
  // Stadium stands/bleachers
  const standMaterial = new THREE.MeshStandardMaterial({
    color: 0x4A4A4A,
    roughness: 0.8,
    metalness: 0.1
  })

  // Create stadium bowl structure
  const standGeometry = new THREE.BoxGeometry(8, 12, 70)
  
  // Left stand
  const leftStand = new THREE.Mesh(standGeometry, standMaterial)
  leftStand.position.set(-30, 6, 0)
  leftStand.castShadow = true
  scene.add(leftStand)

  // Right stand
  const rightStand = new THREE.Mesh(standGeometry, standMaterial)
  rightStand.position.set(30, 6, 0)
  rightStand.castShadow = true
  scene.add(rightStand)

  // Back stands
  const backStandGeometry = new THREE.BoxGeometry(60, 10, 8)
  
  const backStand1 = new THREE.Mesh(backStandGeometry, standMaterial)
  backStand1.position.set(0, 5, -38)
  backStand1.castShadow = true
  scene.add(backStand1)

  const backStand2 = new THREE.Mesh(backStandGeometry, standMaterial)
  backStand2.position.set(0, 5, 38)
  backStand2.castShadow = true
  scene.add(backStand2)

  // Add crowd (colorful dots to simulate people)
  const crowdColors = [0xFF6B6B, 0x4ECDC4, 0x45B7D1, 0xF7DC6F, 0xBB8FCE, 0x85C1E9]
  
  // Left stand crowd
  for (let i = 0; i < 100; i++) {
    const crowdGeometry = new THREE.BoxGeometry(0.4, 0.8, 0.4)
    const crowdMaterial = new THREE.MeshStandardMaterial({
      color: crowdColors[Math.floor(Math.random() * crowdColors.length)],
      roughness: 0.8
    })
    const person = new THREE.Mesh(crowdGeometry, crowdMaterial)
    person.position.set(
      -26 + Math.random() * 4,
      8 + Math.random() * 6,
      -30 + Math.random() * 60
    )
    scene.add(person)
  }

  // Right stand crowd
  for (let i = 0; i < 100; i++) {
    const crowdGeometry = new THREE.BoxGeometry(0.4, 0.8, 0.4)
    const crowdMaterial = new THREE.MeshStandardMaterial({
      color: crowdColors[Math.floor(Math.random() * crowdColors.length)],
      roughness: 0.8
    })
    const person = new THREE.Mesh(crowdGeometry, crowdMaterial)
    person.position.set(
      26 + Math.random() * 4,
      8 + Math.random() * 6,
      -30 + Math.random() * 60
    )
    scene.add(person)
  }

  // Stadium lights/floodlights
  const lightPoleGeometry = new THREE.CylinderGeometry(0.3, 0.5, 20, 8)
  const lightPoleMaterial = new THREE.MeshStandardMaterial({
    color: 0x666666,
    metalness: 0.7,
    roughness: 0.3
  })

  // Light fixtures
  const lightFixtureGeometry = new THREE.BoxGeometry(2, 0.5, 1)
  const lightFixtureMaterial = new THREE.MeshStandardMaterial({
    color: 0xFFFFFF,
    emissive: 0x444444,
    emissiveIntensity: 0.2
  })

  // Four corner floodlight towers
  const towerPositions = [
    [-35, 10, -35],
    [35, 10, -35],
    [-35, 10, 35],
    [35, 10, 35]
  ]

  towerPositions.forEach(pos => {
    // Pole
    const pole = new THREE.Mesh(lightPoleGeometry, lightPoleMaterial)
    pole.position.set(pos[0], pos[1], pos[2])
    pole.castShadow = true
    scene.add(pole)

    // Light fixtures on top
    for (let i = 0; i < 4; i++) {
      const fixture = new THREE.Mesh(lightFixtureGeometry, lightFixtureMaterial)
      fixture.position.set(
        pos[0] + (i % 2 - 0.5) * 1.5,
        pos[1] + 10,
        pos[2] + (Math.floor(i / 2) - 0.5) * 1.5
      )
      fixture.rotation.x = Math.PI / 6 // Angle downward
      scene.add(fixture)
    }
  })

  // Night city skyline
  const buildingMaterial = new THREE.MeshStandardMaterial({
    color: 0x1a1a2e, // Dark blue-gray for night
    roughness: 0.9,
    metalness: 0.1
  })

  // Background buildings - darker and more atmospheric
  for (let i = 0; i < 25; i++) {
    const height = 20 + Math.random() * 40
    const width = 4 + Math.random() * 6
    const depth = 4 + Math.random() * 6
    
    const buildingGeometry = new THREE.BoxGeometry(width, height, depth)
    const building = new THREE.Mesh(buildingGeometry, buildingMaterial)
    
    const angle = (i / 25) * Math.PI * 2
    const distance = 100 + Math.random() * 50
    
    building.position.set(
      Math.cos(angle) * distance,
      height / 2,
      Math.sin(angle) * distance
    )
    scene.add(building) // Remove shadows for performance
  }

  // Glowing city lights - more dramatic
  const windowColors = [0xFFFF88, 0xFF6B6B, 0x4ECDC4, 0x45B7D1, 0xF7DC6F]
  
  for (let i = 0; i < 80; i++) {
    const windowGeometry = new THREE.PlaneGeometry(1.2, 1.8)
    const windowMaterial = new THREE.MeshBasicMaterial({
      color: windowColors[Math.floor(Math.random() * windowColors.length)],
      transparent: true,
      opacity: 0.8
    })
    const window = new THREE.Mesh(windowGeometry, windowMaterial)
    
    const angle = Math.random() * Math.PI * 2
    const distance = 95 + Math.random() * 55
    
    window.position.set(
      Math.cos(angle) * distance,
      8 + Math.random() * 30,
      Math.sin(angle) * distance
    )
    window.lookAt(0, window.position.y, 0)
    scene.add(window)
  }

  // Dark night sky
  const skyGeometry = new THREE.SphereGeometry(200, 16, 8)
  const skyMaterial = new THREE.MeshBasicMaterial({
    color: 0x0a0a1a, // Very dark blue-black
    side: THREE.BackSide
  })
  const sky = new THREE.Mesh(skyGeometry, skyMaterial)
  sky.position.y = 0
  scene.add(sky)

  // Add some stars
  const starGeometry = new THREE.SphereGeometry(0.1, 4, 4)
  const starMaterial = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.8
  })

  for (let i = 0; i < 100; i++) {
    const star = new THREE.Mesh(starGeometry, starMaterial)
    const angle = Math.random() * Math.PI * 2
    const elevation = Math.random() * Math.PI * 0.3 + Math.PI * 0.2
    const distance = 180
    
    star.position.set(
      Math.cos(angle) * Math.cos(elevation) * distance,
      Math.sin(elevation) * distance + 50,
      Math.sin(angle) * Math.cos(elevation) * distance
    )
    scene.add(star)
  }
}

// Create car
function createCar(team: string = 'team1') {
  const carGroup = new THREE.Group()

  // Team-based car colors
  const teamColors = {
    team1: 0xCC0000, // Red for team1
    team2: 0x0066CC  // Blue for team2
  }

  // Car body - metallic with team colors
  const bodyGeometry = new THREE.BoxGeometry(2, 0.8, 4)
  const bodyMaterial = new THREE.MeshStandardMaterial({
    color: teamColors[team as keyof typeof teamColors] || teamColors.team1,
    metalness: 0.8,
    roughness: 0.2,
    emissive: team === 'team1' ? 0x220000 : 0x000022, // Team-based glow
    emissiveIntensity: 0.1
  })
  const body = new THREE.Mesh(bodyGeometry, bodyMaterial)
  body.position.y = 0.4
  body.castShadow = true
  carGroup.add(body)

  // Racing stripe on the hood
  const stripeGeometry = new THREE.BoxGeometry(2.1, 0.05, 0.8)
  const stripeMaterial = new THREE.MeshStandardMaterial({
    color: 0xFFD700, // Gold stripe
    metalness: 0.9,
    roughness: 0.1
  })
  const stripe = new THREE.Mesh(stripeGeometry, stripeMaterial)
  stripe.position.set(0, 0.81, 1.2)
  stripe.castShadow = true
  carGroup.add(stripe)

  // Wheels - metallic with tire tread effect
  const wheelGeometry = new THREE.CylinderGeometry(0.4, 0.4, 0.3, 16)
  const wheelMaterial = new THREE.MeshStandardMaterial({
    color: 0x1a1a1a, // Dark tire
    metalness: 0.1,
    roughness: 0.9
  })

  // Wheel rim material
  const rimMaterial = new THREE.MeshStandardMaterial({
    color: 0xC0C0C0, // Silver
    metalness: 0.9,
    roughness: 0.1
  })

  const wheelPositions = [
    [-1.2, 0.2, 1.5],   // Front left
    [1.2, 0.2, 1.5],    // Front right
    [-1.2, 0.2, -1.5],  // Back left
    [1.2, 0.2, -1.5]    // Back right
  ]

  wheelPositions.forEach(pos => {
    // Tire
    const tire = new THREE.Mesh(wheelGeometry, wheelMaterial)
    tire.position.set(pos[0], pos[1], pos[2])
    tire.rotation.z = Math.PI / 2
    tire.castShadow = true
    carGroup.add(tire)

    // Rim (smaller cylinder on the wheel)
    const rimGeometry = new THREE.CylinderGeometry(0.25, 0.25, 0.32, 8)
    const rim = new THREE.Mesh(rimGeometry, rimMaterial)
    rim.position.set(pos[0], pos[1], pos[2])
    rim.rotation.z = Math.PI / 2
    rim.castShadow = true
    carGroup.add(rim)
  })

  return carGroup
}

// Create football
function createBall() {
  const ballGeometry = new THREE.SphereGeometry(1.25, 16, 16) // 2.5x bigger (0.5 * 2.5 = 1.25)
  const ballMaterial = new THREE.MeshStandardMaterial({
    color: 0xFFFFFF,
    roughness: 0.3,
    metalness: 0.1
  })
  const ball = new THREE.Mesh(ballGeometry, ballMaterial)
  ball.position.copy(ballPosition)
  ball.castShadow = true
  ball.receiveShadow = true
  scene.add(ball)

  return ball
}

// Create ball trail effect
function createBallTrail() {
  const trailGeometry = new THREE.BufferGeometry()
  const trailMaterial = new THREE.PointsMaterial({
    color: 0xffffff,
    size: 0.15,
    transparent: true,
    opacity: 0.7,
    blending: THREE.AdditiveBlending
  })
  
  particleSystem = new THREE.Points(trailGeometry, trailMaterial)
  scene.add(particleSystem)
}

// Create boost fire effect
function createBoostFire() {
  const fireGeometry = new THREE.BufferGeometry()
  const fireMaterial = new THREE.PointsMaterial({
    color: 0xff4400,
    size: 0.3,
    transparent: true,
    opacity: 0.8,
    blending: THREE.AdditiveBlending,
    vertexColors: true
  })
  
  boostFireSystem = new THREE.Points(fireGeometry, fireMaterial)
  scene.add(boostFireSystem)
}

function updateBallTrail() {
  if (!particleSystem) return

  // Add current position to trail
  ballTrail.push(ballPosition.clone())
  
  // Limit trail length
  if (ballTrail.length > 30) {
    ballTrail.shift()
  }

  // Update particle system
  const positions = new Float32Array(ballTrail.length * 3)
  for (let i = 0; i < ballTrail.length; i++) {
    positions[i * 3] = ballTrail[i].x
    positions[i * 3 + 1] = ballTrail[i].y
    positions[i * 3 + 2] = ballTrail[i].z
  }

  particleSystem.geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
}

function updateBoostFire(deltaTime: number) {
  if (!boostFireSystem || !boostActive) {
    if (boostFireSystem) {
      boostFireSystem.visible = false
    }
    return
  }

  boostFireSystem.visible = true

  // Add new fire particles behind the car
  const fireCount = 20
  for (let i = 0; i < fireCount; i++) {
    const fireParticle = new THREE.Vector3(
      carPosition.x + (Math.random() - 0.5) * 2, // Random spread
      carPosition.y + 0.2,
      carPosition.z + 3 + Math.random() * 2 // Behind the car
    )
    boostFireParticles.push(fireParticle)
  }

  // Update existing particles
  for (let i = boostFireParticles.length - 1; i >= 0; i--) {
    const particle = boostFireParticles[i]
    
    // Move particles backward and add some randomness
    particle.z += 8 * deltaTime // Move backward
    particle.x += (Math.random() - 0.5) * 2 * deltaTime // Random drift
    particle.y += (Math.random() - 0.5) * 1 * deltaTime
    
    // Remove particles that are too far behind
    if (particle.z > carPosition.z + 10) {
      boostFireParticles.splice(i, 1)
    }
  }

  // Limit particle count for performance
  if (boostFireParticles.length > 100) {
    boostFireParticles = boostFireParticles.slice(-100)
  }

  // Update particle system
  const positions = new Float32Array(boostFireParticles.length * 3)
  const colors = new Float32Array(boostFireParticles.length * 3)
  
  for (let i = 0; i < boostFireParticles.length; i++) {
    positions[i * 3] = boostFireParticles[i].x
    positions[i * 3 + 1] = boostFireParticles[i].y
    positions[i * 3 + 2] = boostFireParticles[i].z
    
    // Color gradient from orange to red
    const intensity = Math.random()
    colors[i * 3] = 1.0 // Red
    colors[i * 3 + 1] = 0.2 + intensity * 0.3 // Green (orange)
    colors[i * 3 + 2] = 0.0 // Blue
  }

  boostFireSystem.geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  boostFireSystem.geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3))
}

// Create celebration particles
function createCelebrationParticles() {
  const particleGeometry = new THREE.BufferGeometry()
  const particleMaterial = new THREE.PointsMaterial({
    size: 0.8,
    transparent: true,
    opacity: 0.9,
    blending: THREE.AdditiveBlending,
    vertexColors: true
  })
  
  celebrationParticles = new THREE.Points(particleGeometry, particleMaterial)
  celebrationParticles.visible = false
  scene.add(celebrationParticles)
}

function triggerCelebrationParticles(goalPos: THREE.Vector3) {
  celebrationParticlePositions = []
  celebrationParticleVelocities = []
  
  // Create burst of particles from goal position
  const particleCount = 100
  for (let i = 0; i < particleCount; i++) {
    const position = goalPos.clone()
    position.x += (Math.random() - 0.5) * 8 // Spread across goal width
    position.y += Math.random() * 3 // Random height variation
    
    const velocity = new THREE.Vector3(
      (Math.random() - 0.5) * 25, // Random X velocity
      Math.random() * 20 + 10,    // Strong upward velocity
      (Math.random() - 0.5) * 25  // Random Z velocity
    )
    
    celebrationParticlePositions.push(position)
    celebrationParticleVelocities.push(velocity)
  }
  
  celebrationParticles!.visible = true
}

function updateCelebrationParticles(deltaTime: number) {
  if (!celebrationParticles || !celebrationParticles.visible) return
  
  // Update particle positions
  for (let i = celebrationParticlePositions.length - 1; i >= 0; i--) {
    const position = celebrationParticlePositions[i]
    const velocity = celebrationParticleVelocities[i]
    
    // Apply gravity
    velocity.y -= 30 * deltaTime
    
    // Update position
    position.add(velocity.clone().multiplyScalar(deltaTime))
    
    // Remove particles that have fallen too low
    if (position.y < -5) {
      celebrationParticlePositions.splice(i, 1)
      celebrationParticleVelocities.splice(i, 1)
    }
  }
  
  // Update particle system
  if (celebrationParticlePositions.length > 0) {
    const positions = new Float32Array(celebrationParticlePositions.length * 3)
    const colors = new Float32Array(celebrationParticlePositions.length * 3)
    
    // Celebration colors: gold, silver, red, blue, green
    const celebColors = [
      [1.0, 0.84, 0.0],    // Gold
      [0.75, 0.75, 0.75],  // Silver
      [1.0, 0.2, 0.2],     // Red
      [0.2, 0.4, 1.0],     // Blue
      [0.2, 1.0, 0.2]      // Green
    ]
    
    for (let i = 0; i < celebrationParticlePositions.length; i++) {
      positions[i * 3] = celebrationParticlePositions[i].x
      positions[i * 3 + 1] = celebrationParticlePositions[i].y
      positions[i * 3 + 2] = celebrationParticlePositions[i].z
      
      // Assign random color to each particle
      const colorIndex = i % celebColors.length
      colors[i * 3] = celebColors[colorIndex][0]
      colors[i * 3 + 1] = celebColors[colorIndex][1]
      colors[i * 3 + 2] = celebColors[colorIndex][2]
    }
    celebrationParticles.geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
    celebrationParticles.geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3))
  } else {
    celebrationParticles.visible = false
  }
}

// Create dramatic night lighting
function createLighting() {
  // Very low ambient light for night atmosphere
  const ambientLight = new THREE.AmbientLight(0x1a1a2e, 0.2)
  scene.add(ambientLight)

  // Stadium floodlights - main illumination
  const floodlightPositions = [
    [-25, 30, -25], [25, 30, -25], [-25, 30, 25], [25, 30, 25]
  ]

  floodlightPositions.forEach((pos) => {
    const floodlight = new THREE.SpotLight(0xffffff, 2.0, 80, Math.PI / 4, 0.3, 0.5)
    floodlight.position.set(pos[0], pos[1], pos[2])
    floodlight.target.position.set(0, 0, 0)
    floodlight.castShadow = true
    floodlight.shadow.mapSize.width = 1024
    floodlight.shadow.mapSize.height = 1024
    floodlight.shadow.camera.near = 10
    floodlight.shadow.camera.far = 80
    scene.add(floodlight)
    scene.add(floodlight.target)
  })

  // Additional field lighting for better visibility
  const fieldLight = new THREE.DirectionalLight(0xffffff, 0.8)
  fieldLight.position.set(0, 40, 0)
  fieldLight.castShadow = true
  fieldLight.shadow.mapSize.width = 2048
  fieldLight.shadow.mapSize.height = 2048
  fieldLight.shadow.camera.near = 10
  fieldLight.shadow.camera.far = 80
  fieldLight.shadow.camera.left = -40
  fieldLight.shadow.camera.right = 40
  fieldLight.shadow.camera.top = 40
  fieldLight.shadow.camera.bottom = -40
  fieldLight.shadow.bias = -0.0001
  scene.add(fieldLight)

  // Subtle blue rim lighting for atmosphere
  const rimLight = new THREE.DirectionalLight(0x4169E1, 0.3)
  rimLight.position.set(0, 20, -50)
  scene.add(rimLight)
}

// Declare game objects
let car: THREE.Group
let ball: THREE.Mesh

// Initialize game objects (will be called after lobby)
function initGame() {
  createField()
  createLighting()
  createBallTrail()
  createBoostFire()
  createCelebrationParticles()
  car = createCar(PREFERRED_TEAM) // Make car mutable for team changes
  ball = createBall()
  scene.add(car)

  // Position camera
  camera.position.set(0, 8, 10)
  camera.lookAt(0, 0, 0)

  gameStarted = true
}

// Team-based spawn positions
const teamSpawnPositions = {
  team1: [
    { x: -2, y: 0, z: -10 }, // Team1 player 1
    { x: 2, y: 0, z: -10 }   // Team1 player 2
  ],
  team2: [
    { x: -2, y: 0, z: 10 },  // Team2 player 1
    { x: 2, y: 0, z: 10 }    // Team2 player 2
  ]
}

// // Multiplayer helpers
// function ensureRemotePlayer(playerId: string, team: string, slotIndex: number) {
//   if (playerId === selfId) return
//   if (!remotePlayers[playerId]) {
//     const remoteCar = createCar(team)
    
//     // Set initial spawn position based on team and slot
//     const teamPositions = teamSpawnPositions[team as keyof typeof teamSpawnPositions] || teamSpawnPositions.team1
//     const spawnIndex = slotIndex % teamPositions.length
//     const spawnPos = teamPositions[spawnIndex]
//     remoteCar.position.set(spawnPos.x, spawnPos.y, spawnPos.z)
    
//     scene.add(remoteCar)
//     remotePlayers[playerId] = { car: remoteCar, team, slotIndex }
//   }
// }

// function removeRemotePlayer(playerId: string) {
//   const playerData = remotePlayers[playerId]
//   if (playerData) {
//     scene.remove(playerData.car)
//     delete remotePlayers[playerId]
//   }
// }

// function initMultiplayer() {
//   const url = `ws://${window.location.hostname}:5174`
//   console.log('Connecting to WebSocket server at:', url, 'with UUID:', CLIENT_UUID)
//   socket = new WebSocket(url)

//   socket.onopen = () => {
//     console.log('WebSocket connected successfully!')
//     selfId = CLIENT_UUID
//     console.log('Joining room:', ROOM_ID, 'as', PLAYER_NAME, 'preferred team:', PREFERRED_TEAM)

//     // Send join room message
//     socket!.send(JSON.stringify({
//       type: 'join_room',
//       roomId: ROOM_ID,
//       name: PLAYER_NAME,
//       preferredTeam: PREFERRED_TEAM
//     }))

//     // Send initial state if we become host
//     setTimeout(() => {
//       if (isHost && socket && socket.readyState === WebSocket.OPEN) {
//         socket.send(JSON.stringify({
//           type: 'host_state',
//           score,
//           ball: {
//             pos: [ballPosition.x, ballPosition.y, ballPosition.z],
//             vel: [ballVelocity.x, ballVelocity.y, ballVelocity.z],
//             spin: [ballSpin.x, ballSpin.y, ballSpin.z]
//           },
//           celebration: { isActive: false, startTime: 0, goalPosition: [0,0,0] }
//         }))
//       }
//     }, 100) // Small delay to ensure room setup is complete
//   }

//   socket.onclose = () => {
//     console.log('WebSocket disconnected')
//     // Fall back to single-player simulation
//     isHost = true
//   }

//   socket.onerror = (error) => {
//     console.error('WebSocket connection error:', error)
//     // If cannot connect, keep local simulation running
//     isHost = true
//   }

//   socket.onmessage = (event) => {
//     try {
//       const message = JSON.parse(event.data)

//       if (message.type === 'room_full') {
//         alert('Room is full! Maximum 4 players allowed.')
//       }

//       else if (message.type === 'room_update') {
//         console.log('🎮 Room update received:', message)
//         console.log('🆔 My ID:', selfId, 'Host ID:', message.hostId)
//         console.log('👥 Players in room:', message.players.length)
//         console.log('🔴 Team 1:', message.teams.team1)
//         console.log('🔵 Team 2:', message.teams.team2)

//         const wasHost = isHost
//         isHost = message.hostId === selfId
//         console.log('👑 Am I host?', isHost, '(was:', wasHost, ')')

//         if (isHost !== wasHost) {
//           console.log(isHost ? '👑 I became the HOST!' : '👤 I am now a CLIENT')
//         }

//         // Update room players list
//         roomPlayers.length = 0
//         roomPlayers.push(...message.players)

//         // Find my team and slot info
//         const myPlayerData = message.players.find((p: any) => p.id === selfId)
//         if (myPlayerData) {
//           myTeam = myPlayerData.team
//           mySlotIndex = myPlayerData.slotIndex

//           // Position my car based on team
//           const teamPositions = teamSpawnPositions[myTeam as keyof typeof teamSpawnPositions]
//           if (teamPositions) {
//             const spawnIndex = message.teams[myTeam].findIndex((p: any) => p.id === selfId)
//             if (spawnIndex !== -1 && spawnIndex < teamPositions.length) {
//               const spawnPos = teamPositions[spawnIndex]
//               carPosition.set(spawnPos.x, spawnPos.y, spawnPos.z)
//               car.position.copy(carPosition)
//             }
//           }

//           // Update car color based on team
//           scene.remove(car)
//           car = createCar(myTeam)
//           car.position.copy(carPosition)
//           car.rotation.copy(carRotation)
//           scene.add(car)
//         }

//         // Cleanup players that left
//         const currentPlayers = new Set(message.players.map((p: any) => p.id))
//         Object.keys(remotePlayers).forEach((pid) => {
//           if (!currentPlayers.has(pid)) removeRemotePlayer(pid)
//         })

//         // Ensure existing players have avatars
//         message.players.forEach((playerData: any) => {
//           if (playerData.id !== selfId) {
//             ensureRemotePlayer(playerData.id, playerData.team, playerData.slotIndex)
//           }
//         })
//       }

//       else if (message.type === 'player_state') {
//         if (!message || message.playerId === selfId) return
//         ensureRemotePlayer(message.playerId, message.team, message.slotIndex)
//         const playerData = remotePlayers[message.playerId]
//         if (playerData) {
//           playerData.car.position.set(message.position[0], message.position[1], message.position[2])
//           playerData.car.rotation.set(0, message.rotationY, 0)
//         }
//       }

//       else if (message.type === 'state_sync') {
//         if (isHost) {
//           console.log('WARNING: Host received state_sync - this should not happen!')
//           return
//         }
//         console.log('Client received state sync:', message)
//         // Score
//         score = message.score
//         // Ball
//         const [bx, by, bz] = message.ball.pos
//         const [vx, vy, vz] = message.ball.vel
//         const [sx, sy, sz] = message.ball.spin
//         ballPosition.set(bx, by, bz)
//         ballVelocity.set(vx, vy, vz)
//         ballSpin.set(sx, sy, sz)
//         ball.position.copy(ballPosition)

//         // Celebration sync
//         if (message.celebration && message.celebration.isActive) {
//           if (!goalCelebration.isActive) {
//             const gp = new THREE.Vector3(
//               message.celebration.goalPosition[0],
//               message.celebration.goalPosition[1],
//               message.celebration.goalPosition[2]
//             )
//             startGoalCelebration(gp)
//             goalCelebration.startTime = message.celebration.startTime
//           }
//         } else if (goalCelebration.isActive) {
//           endGoalCelebration()
//         }
//       }
//     } catch (error) {
//       console.error('Error parsing WebSocket message:', error)
//     }
//   }
// }

// Camera will be positioned in initGame()

// Controls
const keys: { [key: string]: boolean } = {}
let isMouseDown = false
let boostActive = false

// Event listeners
document.addEventListener('keydown', (event) => {
  keys[event.code] = true
  if (event.code === 'Space' && canJump && carOnGround) {
    // Jump!
    carVelocity.y = 30 // Even stronger jump force
    carOnGround = false
    canJump = false
    event.preventDefault()
  }
})

document.addEventListener('keyup', (event) => {
  keys[event.code] = false
  if (event.code === 'Space') {
    canJump = true // Allow jumping again when key is released
  }
})

renderer.domElement.addEventListener('mousedown', () => {
  isMouseDown = true
  // Activate boost if we have boost available
  if (boost > 0) {
    boostActive = true
  }
})

renderer.domElement.addEventListener('mouseup', () => {
  isMouseDown = false
  boostActive = false
})

renderer.domElement.addEventListener('mousemove', () => {
  if (isMouseDown) {
    // Mouse movement handling can be added here if needed
  }
})

// Game loop
function updateBoostReserve() {
  // Reset boost every 30 seconds
  const now = Date.now()
  if (now - lastBoostReset >= 30000) { // 30 seconds in milliseconds
    boost = 100
    lastBoostReset = now
  }
}

function updateCar(deltaTime: number) {
  
  const acceleration = 20
  const boostMultiplier = 1.6 // 1.6x faster when boost is active
  const maxSpeed = 15
  const turnSpeed = 3
  const friction = 0.92

  // Handle turning
  if (keys['KeyA']) {
    carAngularVelocity = turnSpeed
  } else if (keys['KeyD']) {
    carAngularVelocity = -turnSpeed
  } else {
    carAngularVelocity *= 0.85 // Gradually slow down rotation
  }

  // Update rotation
  carRotation.y += carAngularVelocity * deltaTime

  // Handle acceleration
  if (keys['KeyW'] || keys['KeyS'] || (keys['Space'] && boost > 0) || boostActive) {
    // Calculate forward direction based on current rotation
    const forward = new THREE.Vector3(0, 0, -1)
    forward.applyEuler(carRotation)

    let accel = acceleration
    
    // Apply boost multiplier if boost is active and we have boost available
    if (boostActive && boost > 0) {
      accel *= boostMultiplier
      // Consume boost
      boost = Math.max(0, boost - 15 * deltaTime)
    } else if (boost < 100) {
      boost = Math.min(100, boost + 1)
    }

    // Apply acceleration
    if (keys['KeyW']) {
      carVelocity.add(forward.clone().multiplyScalar(accel * deltaTime))
    }

    if (keys['KeyS']) {
      carVelocity.add(forward.clone().multiplyScalar(-accel * 0.7 * deltaTime))
    }
  }

  // Apply speed limit
  const speed = carVelocity.length()
  if (speed > maxSpeed) {
    carVelocity.normalize().multiplyScalar(maxSpeed)
  }

  // Apply friction when not accelerating
  if (!keys['KeyW'] && !keys['KeyS'] && !boostActive) {
    carVelocity.multiplyScalar(friction)
  }

  // Apply gravity if not on ground
  if (!carOnGround) {
    carVelocity.y -= 25 * deltaTime // Gravity
  }

  // Update position
  carPosition.add(carVelocity.clone().multiplyScalar(deltaTime))

  // Ground collision (car is 0.8 units tall, so bottom is at carPosition.y)
  if (carPosition.y <= 0) {
    carPosition.y = 0
    carVelocity.y = 0
    carOnGround = true
    canJump = true
  }


  // Boundary checking - keep car on field
  carPosition.x = Math.max(-18, Math.min(18, carPosition.x))
  carPosition.z = Math.max(-28, Math.min(28, carPosition.z))

  // Update car mesh
  car.position.copy(carPosition)
  car.rotation.copy(carRotation)

  // Simple car-ball collision (host authoritative)
  if (isHost) {
    const distance = carPosition.distanceTo(ballPosition)
    if (distance < 3.75) {
      const direction = ballPosition.clone().sub(carPosition).normalize()
      const force = carVelocity.length() * 2
      ballVelocity.add(direction.multiplyScalar(force))
    }
  }
}

function updateBall(deltaTime: number) {
  // Only host simulates the ball
  if (!isHost) {
    // Non-hosts receive ball state via socket, but still update ball trail
    updateBallTrail()
    return
  }
  
  const gravity = -20
  const airResistance = 0.995
  const groundFriction = 0.85
  const wallFriction = 0.9
  const bounce = 0.7
  const spinDecay = 0.98

  // Apply air resistance (stronger when ball is moving faster)
  const speed = ballVelocity.length()
  const airResistanceFactor = Math.pow(airResistance, 1 + speed * 0.01)
  ballVelocity.multiplyScalar(airResistanceFactor)

  // Apply gravity
  ballVelocity.y += gravity * deltaTime

  // Apply Magnus effect (spin affects ball trajectory)
  const magnusForce = new THREE.Vector3()
  magnusForce.crossVectors(ballVelocity, ballSpin)
  magnusForce.multiplyScalar(0.15) // Spin strength
  ballVelocity.add(magnusForce.multiplyScalar(deltaTime))

  // Decay spin over time
  ballSpin.multiplyScalar(spinDecay)

  // Update position
  ballPosition.add(ballVelocity.clone().multiplyScalar(deltaTime))

  // Ground collision with enhanced physics
  if (ballPosition.y < 1.25) {
    ballPosition.y = 1.25
    
    // Enhanced bounce based on velocity and spin
    const impactSpeed = Math.abs(ballVelocity.y)
    const bounceFactor = Math.min(bounce + impactSpeed * 0.02, 0.9)
    ballVelocity.y *= -bounceFactor
    
    // Add spin from ground contact (rolling effect)
    ballSpin.y += ballVelocity.x * 0.2
    ballSpin.x += ballVelocity.z * 0.2
    
    // Ground friction (rolling resistance)
    const frictionFactor = Math.min(groundFriction + impactSpeed * 0.01, 0.95)
    ballVelocity.x *= frictionFactor
    ballVelocity.z *= frictionFactor
  }

  // Wall collisions with spin transfer (side walls)
  if (ballPosition.x < -18 || ballPosition.x > 18) {
    const wallBounce = Math.min(bounce + Math.abs(ballVelocity.x) * 0.01, 0.85)
    ballVelocity.x *= -wallBounce
    ballPosition.x = Math.max(-18, Math.min(18, ballPosition.x))
    
    // Transfer spin on wall hit
    ballSpin.z += ballVelocity.y * 0.3
    ballSpin.y += ballVelocity.z * 0.2
    
    // Wall friction
    ballVelocity.y *= wallFriction
    ballVelocity.z *= wallFriction
  }
  
  // Z walls: allow goal depth. Bounce off back net at z=±33 when within goal width and height
  const withinGoalMouth = Math.abs(ballPosition.x) < 4 && ballPosition.y < 6
  if (!withinGoalMouth) {
    if (ballPosition.z < -28 || ballPosition.z > 28) {
      const wallBounce = Math.min(bounce + Math.abs(ballVelocity.z) * 0.01, 0.85)
      ballVelocity.z *= -wallBounce
      ballPosition.z = Math.max(-28, Math.min(28, ballPosition.z))
      
      // Transfer spin on wall hit
      ballSpin.z += ballVelocity.x * 0.3
      ballSpin.x += ballVelocity.y * 0.2
      
      // Wall friction
      ballVelocity.x *= wallFriction
      ballVelocity.y *= wallFriction
    }
  } else {
    // Inside goal tunnel: allow travel up to back net at ±33 and bounce there
    if (ballPosition.z < -33) {
      const netBounce = Math.min(bounce + Math.abs(ballVelocity.z) * 0.02, 0.9)
      ballVelocity.z *= -netBounce
      ballPosition.z = -33
      ballSpin.x += ballVelocity.y * 0.2
      ballSpin.y += ballVelocity.x * 0.2
      ballVelocity.x *= wallFriction
      ballVelocity.y *= wallFriction
    } else if (ballPosition.z > 33) {
      const netBounce = Math.min(bounce + Math.abs(ballVelocity.z) * 0.02, 0.9)
      ballVelocity.z *= -netBounce
      ballPosition.z = 33
      ballSpin.x += ballVelocity.y * 0.2
      ballSpin.y += ballVelocity.x * 0.2
      ballVelocity.x *= wallFriction
      ballVelocity.y *= wallFriction
    }
  }

  // Update ball mesh with rotation based on spin
  ball.rotation.x += ballSpin.x * deltaTime
  ball.rotation.y += ballSpin.y * deltaTime
  ball.rotation.z += ballSpin.z * deltaTime

  // Update ball position
  ball.position.copy(ballPosition)

  // Update ball trail
  updateBallTrail()
}

function updateCamera() {
  if (goalCelebration.isActive) {
    updateCelebrationCamera()
    return
  }

  // Third-person camera following the car

  // Calculate desired camera position behind the car
  const offset = new THREE.Vector3(0, 6, 10)
  offset.applyEuler(carRotation)

  const desiredPosition = new THREE.Vector3(
    carPosition.x + offset.x,
    carPosition.y + offset.y,
    carPosition.z + offset.z
  )

  // Smooth camera movement
  camera.position.lerp(desiredPosition, 0.05)
  camera.lookAt(carPosition.x, carPosition.y + 1, carPosition.z)
}

function updateCelebrationCamera() {
  const elapsed = Date.now() - goalCelebration.startTime
  const progress = Math.min(elapsed / goalCelebration.duration, 1)
  
  // Create a smooth circular pan around the goal with varying height
  const radius = 15 + Math.sin(progress * Math.PI) * 5 // Vary radius
  const height = 8 + Math.sin(progress * Math.PI * 2) * 3 // Vary height
  const angle = progress * Math.PI * 1.5 // 3/4 circle for more dynamic movement
  
  // Calculate camera position in a circle around the goal
  const cameraX = goalCelebration.goalPosition.x + Math.cos(angle) * radius
  const cameraY = goalCelebration.goalPosition.y + height
  const cameraZ = goalCelebration.goalPosition.z + Math.sin(angle) * radius
  
  // Smooth camera movement with easing
  const targetPosition = new THREE.Vector3(cameraX, cameraY, cameraZ)
  camera.position.lerp(targetPosition, 0.08)
  
  // Look slightly above the goal for better view
  const lookAtTarget = goalCelebration.goalPosition.clone()
  lookAtTarget.y += 2
  camera.lookAt(lookAtTarget)
}

function startGoalCelebration(goalPos: THREE.Vector3) {
  goalCelebration.isActive = true
  goalCelebration.startTime = Date.now()
  goalCelebration.goalPosition.copy(goalPos)
  
  // Store current camera state for smooth transition back
  goalCelebration.cameraStartPosition.copy(camera.position)
  goalCelebration.cameraStartLookAt.copy(new THREE.Vector3(
    carPosition.x, carPosition.y + 1, carPosition.z
  ))
  
  // Do not freeze physics; just dampen slightly for cinematic effect
  carVelocity.multiplyScalar(0.8)
  ballVelocity.multiplyScalar(0.9)
  carAngularVelocity *= 0.5
  
  // Add celebration particles
  triggerCelebrationParticles(goalPos)
}

function checkGoals() {
  // Only host checks goals
  if (!isHost) return
  // Don't check for goals during celebration
  if (goalCelebration.isActive) return
  
  // Check if ball is in goals (mouth at +/-27, allow depth up to +/-33)
  if (ballPosition.z < -27 && Math.abs(ballPosition.x) < 4 && ballPosition.y < 6) {
    score.opponent++
    startGoalCelebration(new THREE.Vector3(0, 0, -30)) // Player goal position
    updateUI()
  } else if (ballPosition.z > 27 && Math.abs(ballPosition.x) < 4 && ballPosition.y < 6) {
    score.player++
    startGoalCelebration(new THREE.Vector3(0, 0, 30)) // Opponent goal position
    updateUI()
  }
}

function resetBall() {
  ballPosition.set(0, 1.25, 0) // Ball in center, on ground
  ballVelocity.set(0, 0, 0)
  ballSpin.set(0, 0, 0) // Reset ball spin
  ballTrail.length = 0 // Clear ball trail

  // Reset own car to team spawn position
  let teamPositions;
  if (myTeam === 'team1') {
    teamPositions = teamSpawnPositions.team1;
  } else if (myTeam === 'team2') {
    teamPositions = teamSpawnPositions.team2;
  } else {
    teamPositions = undefined;
  }
  if (teamPositions && roomPlayers.length > 0) {
    const myIndex = roomPlayers.filter(p => p.team === myTeam).findIndex(p => p.id === selfId)
    if (myIndex !== -1 && myIndex < teamPositions.length) {
      const spawnPos = teamPositions[myIndex]
      carPosition.set(spawnPos.x, spawnPos.y, spawnPos.z)
    }
  } else {
    carPosition.set(0, 0, -5) // Fallback position
  }
  
  carVelocity.set(0, 0, 0)
  carRotation.set(0, 0, 0)
  carAngularVelocity = 0
  carOnGround = true
  canJump = true
  
  // Reset boost system
  boost = 100
  boostActive = false
}

function updateUI() {
  const infoDiv = document.getElementById('info')!
  const boostColor = boost > 50 ? '#00ff00' : boost > 20 ? '#ffff00' : '#ff0000'
  
  let celebrationText = ''
  if (goalCelebration.isActive) {
    const elapsed = Date.now() - goalCelebration.startTime
    
    if (elapsed >= goalCelebration.countdownStart) {
      const remainingMs = Math.max(0, goalCelebration.duration - elapsed)
      const remaining = Math.ceil(remainingMs / 1000)
      celebrationText = `<div style="font-size: 2em; color: #ffd700; text-align: center; margin: 20px 0;">
        <div style="font-size: 3em; font-weight: bold;">${remaining}</div>
        <div>Resuming in...</div>
      </div>`
    } else {
      celebrationText = `<div style="font-size: 2em; color: #ffd700; text-align: center; margin: 20px 0;">
        <div style="font-size: 3em; font-weight: bold;">GOAL!</div>
        <div>Celebrating...</div>
      </div>`
    }
  }
  
  // Build team info
  let teamInfo = ''
  if (roomPlayers.length > 0) {
    const team1Players = roomPlayers.filter(p => p.team === 'team1')
    const team2Players = roomPlayers.filter(p => p.team === 'team2')
    
    teamInfo = `
      <div style="display: flex; justify-content: space-between; margin: 10px 0;">
        <div style="color: #CC0000; font-weight: bold;">
          Team 1 (Red): ${team1Players.map(p => p.name).join(', ') || 'None'}
        </div>
        <div style="color: #0066CC; font-weight: bold;">
          Team 2 (Blue): ${team2Players.map(p => p.name).join(', ') || 'None'}
        </div>
      </div>
    `
  }
  
  const myTeamColor = myTeam === 'team1' ? '#CC0000' : '#0066CC'
  
  const connectionStatus = socket && socket.readyState === WebSocket.OPEN ?
    `<span style="color: #00ff00">🟢 Connected</span>` :
    `<span style="color: #ff0000">🔴 Disconnected</span>`

  const hostStatus = isHost ?
    `<span style="color: #ffd700">👑 HOST</span>` :
    `<span style="color: #87ceeb">👤 CLIENT</span>`

  infoDiv.innerHTML = `
    <h1>Rocket League Football</h1>
    <p>Team 1: ${score.player} - ${score.opponent} :Team 2</p>
    <p>Your Team: <span style="color: ${myTeamColor}">${myTeam === 'team1' ? 'Red' : 'Blue'}</span> | ${hostStatus}</p>
    <p>Boost: <span style="color: ${boostColor}">${Math.round(boost)}%</span></p>
    ${teamInfo}
    ${celebrationText}
    <p>WASD: Move • Mouse: Boost (1.6x speed) • Space: Jump</p>
    <p>Room: ${ROOM_ID} | Players: ${roomPlayers.length}/4 | ${connectionStatus}</p>
  `
}

function updateCelebration() {
  if (!goalCelebration.isActive) return
  
  const elapsed = Date.now() - goalCelebration.startTime
  
  // Check if celebration is over
  if (elapsed >= goalCelebration.duration) {
    endGoalCelebration()
  }
}

function endGoalCelebration() {
  goalCelebration.isActive = false
  
  // Reset only on host; clients receive new state
  if (isHost) {
    resetBall()
  }
  
  // Hide and clear celebration particles
  if (celebrationParticles) {
    celebrationParticles.visible = false
    celebrationParticlePositions = []
    celebrationParticleVelocities = []
  }
}

// Animation loop
let lastTime = 0
function animate(currentTime: number) {
  requestAnimationFrame(animate)

  // Only run game logic if game has started
  if (gameStarted) {
    // Calculate delta time
    const deltaTime = Math.min((currentTime - lastTime) / 1000, 1/30) // Cap at 30fps minimum
    lastTime = currentTime

    // Update boost reserve system
    updateBoostReserve()

    // Update car controls
    updateCar(deltaTime)

    // Update ball physics
    updateBall(deltaTime)

    // Update boost fire effects
    updateBoostFire(deltaTime)

    // Update celebration effects
    updateCelebrationParticles(deltaTime)

    // Update camera
    updateCamera()

    // Check for goals
    checkGoals()

    // Update celebration state
    updateCelebration()

    // Update UI
    updateUI()

    // Networking: send frequent updates
    if (socket && socket.readyState === WebSocket.OPEN) {
      const now = performance.now()
      // Send player transform ~10Hz (reduced frequency)
      if (now - lastPlayerStateSentAt > 100) {
        lastPlayerStateSentAt = now
        socket.send(JSON.stringify({
          type: 'player_state',
          position: [carPosition.x, carPosition.y, carPosition.z],
          rotationY: carRotation.y
        }))
      }
      // Host sends authoritative game state ~10Hz (reduced frequency)
      if (isHost && now - lastHostStateSentAt > 100) {
        lastHostStateSentAt = now
        socket.send(JSON.stringify({
          type: 'host_state',
          score,
          ball: {
            pos: [ballPosition.x, ballPosition.y, ballPosition.z],
            vel: [ballVelocity.x, ballVelocity.y, ballVelocity.z],
            spin: [ballSpin.x, ballSpin.y, ballSpin.z]
          },
          celebration: goalCelebration.isActive ? {
            isActive: true,
            startTime: goalCelebration.startTime,
            goalPosition: [goalCelebration.goalPosition.x, goalCelebration.goalPosition.y, goalCelebration.goalPosition.z]
          } : { isActive: false, startTime: 0, goalPosition: [0,0,0] }
        }))
      }
    }
  }

  renderer.render(scene, camera)
}

// Handle window resize
window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight
  camera.updateProjectionMatrix()
  renderer.setSize(window.innerWidth, window.innerHeight)
})

// Initialize lobby
function initLobby() {
  const lobbyDiv = document.getElementById('lobby')!
  const joinButton = document.getElementById('joinGame')!
  const playerNameInput = document.getElementById('playerName') as HTMLInputElement
  const roomIdInput = document.getElementById('roomId') as HTMLInputElement

  // Fill from URL params if provided
  if (PLAYER_NAME) playerNameInput.value = PLAYER_NAME
  if (ROOM_ID) roomIdInput.value = ROOM_ID

  joinButton.addEventListener('click', () => {
    const playerName = playerNameInput.value.trim()
    const roomId = roomIdInput.value.trim()
    const selectedTeam = (document.querySelector('input[name="team"]:checked') as HTMLInputElement).value

    if (!playerName) {
      alert('Please enter a player name!')
      return
    }

    if (!roomId) {
      alert('Please enter a room ID!')
      return
    }

    // Set game configuration
    PLAYER_NAME = playerName
    ROOM_ID = roomId
    PREFERRED_TEAM = selectedTeam

    // Hide lobby and show game
    lobbyDiv.style.display = 'none'
    document.getElementById('app')!.style.display = 'block'
    document.getElementById('info')!.style.display = 'block'

    // Initialize game
    initGame()

    // Initialize UI
    updateUI()

    // Initialize multiplayer
    // initMultiplayer() // Disabled - local play only

    // Initialize boost reset timer
    lastBoostReset = Date.now()

    // Start game loop
    animate(0)
  })
}

// Initialize the lobby system
initLobby()
